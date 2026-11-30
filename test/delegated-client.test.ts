import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportJWK} from 'jose';
import {mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {MemoirClient,HttpCommandBackend,type CommandBackend} from '../src/memoir-client.ts';
import {createClientMcp,createClientService} from '../src/client-mcp.ts';
import {grantDelegatedReading,revokeDelegatedReading,publicSigningKey,type DelegatedConfiguration} from '../src/delegated-read-auth.ts';
import {digest,row} from '../src/store.ts';
import {contentRevision} from '../src/pages.ts';
import {DelegatedReadAuthority,frameDelegatedPacket,readingOperation} from '../src/delegated-read-client.ts';
import {ClientStateStore} from '../src/client-state.ts';
import {ClientReadingRoutes} from '../src/client-reading-routes.ts';
const id=()=>crypto.randomUUID(),text=(r:any)=>r.content.map((c:any)=>c.text).join('\n\n');
const context=(r:any)=>/Context ID: (c-[a-z0-9]+)/.exec(text(r))![1];
async function fixture(){
  let clock=Date.parse('2026-10-25T12:00:00Z'),clientClock=clock;
  const dir=mkdtempSync(join(tmpdir(),'memoir-delegated-client-'));
  const make=(name:string)=>{const {engine:e,unit}=createUnitEngine(join(dir,name),name,id(),{now:()=>new Date(clock).toISOString()});const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(m.memoir,'Fictional Reader',false);return {e,m,a};};
  const finance=make('Finance'),company=make('Company'),issuerKey=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
  const grant=grantDelegatedReading(company.e,company.m.memoir,finance.m.memoir,'finance-key',publicSigningKey(issuerKey));
  const fconfig:DelegatedConfiguration={endpoint:'',issuers:[{memoir:finance.m.memoir,kid:'finance-key',privateJwk:issuerKey,routes:[]}]},cconfig:DelegatedConfiguration={endpoint:'',issuers:[]};
  const fs=createMemoryService(finance.e,{delegated:fconfig}),cs=createMemoryService(company.e,{delegated:cconfig});
  const traffic:{server:string;token:string;proof?:string;body:any}[]=[];
  fs.listen(0,'127.0.0.1');cs.listen(0,'127.0.0.1');await Promise.all([once(fs,'listening'),once(cs,'listening')]);
  fconfig.endpoint=`http://127.0.0.1:${(fs.address() as any).port}/v1/commands`;cconfig.endpoint=`http://127.0.0.1:${(cs.address() as any).port}/v1/commands`;
  fconfig.issuers[0].routes=[{name:'company',target:company.m.memoir,endpoint:cconfig.endpoint,grant}];
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async(input,init)=>{
    const endpoint=String(input),server=endpoint===fconfig.endpoint?'finance':endpoint===cconfig.endpoint?'company':undefined;
    if(server){const headers=new Headers(init?.headers);traffic.push({server,token:headers.get('authorization')??'',proof:headers.get('dpop')??undefined,body:JSON.parse(String(init?.body))});}
    return originalFetch(input,init);
  };
  const backend=new HttpCommandBackend(fconfig.endpoint,finance.a.token),companyBackend=new HttpCommandBackend(cconfig.endpoint,company.a.token);
  const client=(extra:any[]=[],root:CommandBackend=backend)=>new MemoirClient([{name:'finance',backend:root},...extra],{now:()=>Math.floor(clientClock/1000)});
  const page=(name:string,body:string,requires:string[]=[],parent=company.m.index)=>{const p={id:'p_'+id().replaceAll('-',''),memoir:company.m.memoir,name,title:name,parent,requires,links:[],body,revision:'',updated:company.e.now()};p.revision=contentRevision(p);company.e.store.put(row('page',p.id,company.m.memoir,p));const ancestor=company.e.store.get(parent)!;ancestor.data.links.push({target:p.id,door:false});ancestor.data.body+=`\n\n[[${name}]] explains ${name}.`;ancestor.data.revision=contentRevision(ancestor.data);company.e.store.put(ancestor);return p.id;};
  const pre=page('principle','SOURCE PRINCIPLE'),target=page('method','SOURCE METHOD — café 東京',[],pre);
  return {finance,company,grant,fconfig,cconfig,fs,cs,backend,companyBackend,traffic,client,dir,target,pre,now:()=>Math.floor(clientClock/1000),
    count:(server:string,operation?:string)=>traffic.filter(t=>t.server===server&&(!operation||t.body.operation===operation)).length,
    advance:(seconds:number,both=true)=>{clock+=seconds*1000;if(both)clientClock=clock;},sync:()=>clientClock=clock,lag:(seconds:number)=>clientClock=clock-seconds*1000,
    close:async()=>{globalThis.fetch=originalFetch;for(const s of [fs,cs])await new Promise<void>(resolve=>{s.close(()=>resolve());s.closeAllConnections();});finance.e.close();company.e.close();rmSync(dir,{recursive:true,force:true});}};
}
test('durable MCP client restores delegated source credit and private holder after restart',async()=>{
  const f=await fixture(),path=join(realpathSync(f.dir),'client-state','contexts.sqlite');
  const make=()=>new MemoirClient([{name:'finance',backend:f.backend}],{now:f.now,store:new ClientStateStore(path,'fictional-finance')});
  let client=make();try{
    const c=context(await client.call({command:'startup'}));await read(client,c);
    const sessions=f.company.e.store.list('remote-reader').map(r=>r.data.session),issued=f.count('finance','delegated_authorize');
    client.close();client=make();
    assert.match(text(await readOne(client,c)),/SOURCE METHOD/);assert.equal(f.count('finance','delegated_authorize'),issued);
    f.advance(1800);client.close();client=make();
    assert.match(text(await readOne(client,c)),/SOURCE METHOD/);assert.equal(f.count('finance','delegated_authorize'),issued+1);
    assert.deepEqual(f.company.e.store.list('remote-reader').map(r=>r.data.session),sessions);
  }finally{client.close();await f.close();}
});
test('delegated route snapshot restores source credit and the holder through expiration',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c);
    const state=(client as any).contexts.get(c),saved=JSON.parse(JSON.stringify(state.chains.snapshot()));
    const sessions=f.company.e.store.list('remote-reader').map(r=>r.data.session),issued=f.count('finance','delegated_authorize');
    state.chains=new ClientReadingRoutes(f.now,saved);
    assert.deepEqual(state.chains.snapshot(),saved);
    assert.match(text(await readOne(client,c)),/SOURCE METHOD/);
    assert.equal(f.count('finance','delegated_authorize'),issued);
    f.advance(1800);assert.match(text(await readOne(client,c)),/SOURCE METHOD/);
    assert.equal(f.count('finance','delegated_authorize'),issued+1);
    assert.deepEqual(f.company.e.store.list('remote-reader').map(r=>r.data.session),sessions);
    for(const bad of [{...saved,version:2},{...saved,accountKey:{}},{...saved,authorities:saved.authorities.map(([key,value]:any)=>[key,{...value,state:{...value.state,key:{}}}])}])
      assert.throws(()=>new ClientReadingRoutes(f.now,bad),/invalid_client_reading_state/);
  }finally{await f.close();}
});
test('delegated pending request checkpoints before dispatch and roundtrips before a new operation',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c);
    const state=(client as any).contexts.get(c);let checkpoint:any;
    state.chains=new ClientReadingRoutes(f.now,state.chains.snapshot(),()=>{checkpoint=JSON.parse(JSON.stringify(state.chains.snapshot()));});
    const original=globalThis.fetch;let lost=true;
    globalThis.fetch=async(input,init)=>{
      if(String(input)===f.cconfig.endpoint){const pending=checkpoint.readers.find(([,s]:any)=>s.pending)?.[1].pending;
        assert.ok(pending,'pending input was saved before dispatch');assert.equal(pending.requestId,JSON.parse(String(init?.body)).requestId);}
      const response=await original(input,init);if(String(input)===f.cconfig.endpoint&&lost){lost=false;await response.text();throw Error('fictional lost response');}return response;
    };
    assert.equal((await readOne(client,c)).isError,true);
    const attempted=f.traffic.at(-1)!.body;
    state.chains=new ClientReadingRoutes(f.now,checkpoint);
    f.advance(1800);
    const result=await client.call({command:'find',context:c,arguments:{memoir:'company',query:'must not run'}});
    assert.match(text(result),/Retried the earlier read/);assert.match(text(result),/SOURCE METHOD/);
    assert.deepEqual(f.traffic.at(-1)!.body,attempted);
  }finally{await f.close();}
});
test('failed delegated state checkpoint propagates before network even when retried',async()=>{
  const failure=Error('fictional checkpoint failure');let requests=0;
  const backend:CommandBackend={contract:async()=>{throw Error('unused');},command:async()=>{throw Error('unused');},authorize:async()=>{requests++;throw Error('must not run');}};
  const authority=new DelegatedReadAuthority({issuer:'issuer',target:'target',grant:'grant',name:'target',endpoint:'http://127.0.0.1:1/v1/commands'},backend,'c-abc123',()=>0,undefined,()=>{throw failure;});
  for(let i=0;i<2;i++)await assert.rejects(()=>authority.permission(readingOperation(performance.now()+5000)),error=>error===failure);
  assert.equal(requests,0);assert.ok(authority.snapshot().key);
});
const readOne=(client:MemoirClient,c:string,page='method',memoir='company')=>client.call({command:'read',context:c,arguments:{memoir,page}});
/** Scripted reader follows the missing list with separate tool calls. */
async function read(client:MemoirClient,c:string,page='method',memoir='company'):Promise<any>{
  let result=await readOne(client,c,page,memoir);
  const detail=result.content.map((p:any)=>{try{return JSON.parse(p.text);}catch{return null;}}).find((p:any)=>p?.status==='withheld'||p?.error==='system_preparation');
  if(detail?.missing){
    for(const p of detail.missing)await read(client,c,p.page??p.id,p.memoir??memoir);
    result=await readOne(client,c,page,memoir);
  }
  return result;
}
test('a delegated route refuses read_with_preparation before any traffic, and still serves one page per read',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup',arguments:{indexes:false}})),before=f.traffic.length;
    const refused=await client.call({command:'read_with_preparation',context:c,arguments:{memoir:'company',page:'method'}});
    assert.equal(refused.isError,true);assert.equal(JSON.parse(text(refused)).error,'remote_read_only');
    assert.equal(f.traffic.length,before,'no request left the client');assert.equal(f.company.e.store.list('remote-reader').length,0);
    // Outside teaching names the command, so its refusal here names the command that works.
    assert.equal(JSON.parse(text(refused)).message,'read_with_preparation is not available for company, a memoir on another server. Read its pages one at a time with read. Nothing was done.');
    // Any other command a route does not carry keeps the answer it had.
    const other=await client.call({command:'contribute',context:c,arguments:{memoir:'company',text:'Not added.',sources:'own account'}});
    assert.deepEqual(JSON.parse(text(other)),{error:'remote_read_only',message:'company could not complete this page operation. No other account or route was tried. Other prepared destinations remain usable.'});
    assert.equal(f.traffic.length,before);
    // The remote read API answers as before: sizes and a total, no reason, and no total on a match.
    const withheld=text(await readOne(client,c));assert.match(withheld,/"status":"withheld"/);assert.doesNotMatch(withheld,/SOURCE PRINCIPLE|SOURCE METHOD/);
    assert.match(withheld,/"remainingDelivery":\{"pages":3,/);assert.doesNotMatch(withheld,/because/);
    assert.match(text(await read(client,c)),/SOURCE METHOD/);
    const found=text(await client.call({command:'find',context:c,arguments:{memoir:'company',query:'SOURCE METHOD'}}));
    assert.match(found,/"page":"method"/);assert.doesNotMatch(found,/remainingDelivery/);
  }finally{await f.close();}
});
test('Finance-only client discovers Company, delivers complete preparation, and renews only at thirty minutes',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup',arguments:{indexes:false}}));
    assert.equal(f.count('company'),0);assert.equal(f.count('finance','delegated_authorize'),0);
    const withheld=text(await readOne(client,c));assert.match(withheld,/withheld/);assert.doesNotMatch(withheld,/SOURCE PRINCIPLE|SOURCE METHOD/);
    const first=text(await read(client,c));assert.doesNotMatch(first,/SOURCE PRINCIPLE/);assert.match(first,/SOURCE METHOD — café 東京/);
    assert.doesNotMatch(first,/token|renew|dpop|privateJwk|Bearer/);assert.equal(f.count('finance','delegated_authorize'),1);
    assert.equal(f.company.e.store.list('account').length,1,'only fixture reader');
    const sessions=f.company.e.store.list('remote-reader').map(r=>r.data.session),requests=f.count('finance');
    for(const seconds of [100,1000,699]){f.advance(seconds);assert.equal(f.count('finance'),requests);assert.match(text(await read(client,c)),/SOURCE METHOD/);assert.equal(f.count('finance'),requests);}
    f.advance(1);assert.equal(f.count('finance'),requests);assert.match(text(await read(client,c)),/SOURCE METHOD/);assert.equal(f.count('finance','delegated_authorize'),2);
    assert.deepEqual(f.company.e.store.list('remote-reader').map(r=>r.data.session),sessions);
    assert.ok(f.traffic.filter(t=>t.server==='company').every(t=>t.body.operation==='delegated_read'&&!t.token.includes(f.finance.a.token)));
    assert.equal(f.company.e.store.list('task').length,0);
    const prepared=await client.call({command:'preparation',context:c,arguments:{memoir:'company',page:'method'}});assert.equal(prepared.isError,undefined,text(prepared));assert.match(text(prepared),/method/);
    for(const command of ['memory','report','source','send','owner_discussion','task_launch','page_view'])assert.equal((await client.call({command,context:c,arguments:{memoir:'company'}})).isError,true);
    const fresh=context(await client.call({command:'startup',arguments:{indexes:false}}));assert.match(text(await readOne(client,fresh)),/withheld/);
    const restarted=f.client();assert.match(text(await read(restarted,c)),/context_unknown/);
  }finally{await f.close();}
});
test('source-expired cached permission renews once, preserving exact application body and fresh proof',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c);
    f.advance(1800,false);f.lag(1);
    assert.match(text(await read(client,c)),/SOURCE METHOD/);
    assert.equal(f.count('finance','delegated_authorize'),2);
    const reads=f.traffic.filter(t=>t.server==='company');assert.equal(reads.length,6);
    assert.deepEqual(reads.at(-2)!.body,reads.at(-1)!.body);assert.notEqual(reads.at(-2)!.proof,reads.at(-1)!.proof);
  }finally{await f.close();}
});
test('one typed expiry during async read renews and retries once; denial and generic failures do not renew',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c);
    let calls=0;const original=f.company.e.pageFind.bind(f.company.e);
    f.company.e.pageFind=async(...args:any[])=>{const value=await (original as any)(...args);if(calls++===0)f.advance(1800);return value;};
    const result=await client.call({command:'find',context:c,arguments:{memoir:'company',query:'method'}});
    assert.equal(result.isError,undefined,text(result));assert.equal(f.count('finance','delegated_authorize'),2);
    const searches=f.traffic.filter(t=>t.body.command==='find');assert.equal(searches.length,2);assert.deepEqual(searches[0].body,searches[1].body);assert.notEqual(searches[0].proof,searches[1].proof);
    revokeDelegatedReading(f.company.e,f.grant);const issued=f.count('finance','delegated_authorize');assert.equal((await read(client,c)).isError,true);assert.equal(f.count('finance','delegated_authorize'),issued);
  }finally{await f.close();}
});
test('loaded Company wins through alias even unselected or revoked/offline; unresolved identities fail closed',async()=>{
  const f=await fixture();try{
    f.fconfig.issuers[0].routes[0].name='corporate';
    const client=f.client([{name:'company-account',backend:f.companyBackend,startup:false}]),c=context(await client.call({command:'startup'}));
    const prepared=await read(client,c,'method','corporate');assert.match(text(prepared),/SOURCE METHOD/);assert.equal(f.count('finance','delegated_authorize'),0);
    assert.match(text(await read(client,c,'method','corporate')),/SOURCE METHOD/);
    f.company.e.revokeCredential(f.company.a.account);assert.equal((await read(client,c,'method','corporate')).isError,true);assert.equal(f.count('finance','delegated_authorize'),0);
    const offline:CommandBackend={contract:async()=>{throw Error('offline');},command:async()=>{throw Error('offline');}};
    for(const identity of [f.company.m.memoir,undefined]){
      const another=f.client([{name:'closed',backend:offline,startup:false,identity}]),cc=context(await another.call({command:'startup'}));
      assert.equal((await read(another,cc,'method','corporate')).isError,true);assert.equal(f.count('finance','delegated_authorize'),0);
    }
    const cred=f.company.e.store.get(digest(f.company.a.token))!;cred.state='active';f.company.e.store.put(cred);
    const mismatch=f.client([{name:'wrong',backend:f.companyBackend,startup:false,identity:f.finance.m.memoir}]),cc=context(await mismatch.call({command:'startup'}));
    assert.equal((await read(mismatch,cc,'method','corporate')).isError,true);assert.equal(f.count('finance','delegated_authorize'),0);
  }finally{await f.close();}
});
test('locally pending output replays byte-for-byte content without network even across expiry and revocation',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));
    const first=await client.prepare({command:'read',context:c,arguments:{memoir:'company',page:'method'}}),n=f.traffic.length;
    f.advance(1800);revokeDelegatedReading(f.company.e,f.grant);
    const replay=await client.prepare({command:'find',context:c,arguments:{memoir:'company',query:'other'}});
    assert.equal(replay.delivery,first.delivery);assert.deepEqual(replay.result.content.slice(0,-1),first.result.content);assert.equal(f.traffic.length,n);
    client.delivered(first.delivery);assert.equal((await read(client,c)).isError,true);
    assert.match(text(await read(client,c,'index','finance')),/finance/);
  }finally{await f.close();}
});
test('issuer denial at renewal has no alternate route and does not break Finance-independent output',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c);f.finance.e.revokeCredential(f.finance.a.account);
    assert.match(text(await read(client,c)),/SOURCE METHOD/);f.advance(1800);
    const n=f.count('company');assert.equal((await read(client,c)).isError,true);assert.equal(f.count('company'),n);assert.equal(f.count('finance','delegated_authorize'),2);
  }finally{await f.close();}
});
test('invalid preparation receipts, target or request identity never enter the teaching ledger',()=>{
  const request:any={target:'company',requestId:'request',command:'read',role:'external',handleScope:'company/0123456789abcdef',maxBytes:100000};
  const page={id:'sys_x',revision:'a'.repeat(64),status:'delivered',markdown:'EXACT'};
  const packet:any={target:'company',requestId:'request',result:page,handles:{['a'.repeat(64)]:'company/0123456789abcdef/v-abc123'},teaching:[{page:'sys_x',revision:'a'.repeat(64),presentation:digest('EXACT')}]};
  assert.match(text(frameDelegatedPacket(packet,request,'company').result),/EXACT/);
  for(const change of [{handles:undefined},{handles:{}},{handles:{['a'.repeat(64)]:'other/0123456789abcdef/v-abc123'}},{result:{...page,revision:'company/0123456789abcdef/v-abc123'}},{target:'other'},{requestId:'other'},{teaching:[]},{teaching:[{...packet.teaching[0],presentation:digest('other')}]},{result:{...page,deliveredPreparation:[{status:'delivered'}]}}])assert.throws(()=>frameDelegatedPacket({...packet,...change},request,'company'));
});
test('hosted MCP adapter uses the same delegated delivery and normal read surface',async()=>{
  const f=await fixture(),client=f.client(),token='adapter'.repeat(8),server=createClientService([{client,token}]);try{
    server.listen(0,'127.0.0.1');await once(server,'listening');const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/mcp`;
    const rpc=async(args:any)=>{const response=await fetch(endpoint,{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:id(),method:'tools/call',params:{name:'memoir',arguments:args}})});return (await response.json() as any).result;};
    const c=context(await rpc({command:'startup'}));
    const blocked=await rpc({command:'read',context:c,arguments:{memoir:'company',page:'method'}});assert.match(text(blocked),/withheld/);assert.doesNotMatch(text(blocked),/SOURCE METHOD/);
    for(const page of ['index','principle','method'])assert.equal((await rpc({command:'read',context:c,arguments:{memoir:'company',page}})).isError,undefined);
    f.advance(1800);assert.match(text(await rpc({command:'read',context:c,arguments:{memoir:'company',page:'method'}})),/SOURCE METHOD/);assert.equal(f.count('finance','delegated_authorize'),2);
  }finally{await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});await f.close();}
});

test('explicit delegated system recommendation reads the selected teaching source and is reused by the issuer',async()=>{
  const f=await fixture();try{
    const p=f.company.e.store.get(f.target)!;p.data.requires.push('sys_source-help');p.data.revision=contentRevision(p.data);f.company.e.store.put(p);
    const client=f.client(),c=context(await client.call({command:'startup'}));
    const blocked=text(await readOne(client,c));assert.doesNotMatch(blocked,/sys_source-help|SOURCE METHOD/);
    const help=text(await read(client,c,'sys_source-help'));assert.match(help,/# system \/ source-help/);
    const result=text(await read(client,c));assert.ok(!f.traffic.some(t=>t.server==='company'&&t.body.operation==='delegated_read'&&t.body.arguments?.page==='sys_source-help'),'Explicit system reading routes to the selected teaching source');assert.doesNotMatch(result,/# system \/ source-help|# company \/ principle/);assert.match(result,/# company \/ method/);
    assert.doesNotMatch(result,/# system \/ purpose/,'already delivered common teaching is not repeated');
    await read(client,c,'index','finance');
    assert.equal(f.finance.e.store.db.prepare("SELECT COUNT(*) n FROM events WHERE type='system_delivery_acknowledged' AND json_extract(data,'$.page')='sys_source-help'").get()!.n,1);
    const sourceReader=f.company.e.store.list('remote-reader')[0];
    assert.ok(f.company.e.store.db.prepare('SELECT revision FROM credits WHERE session=? AND page=?').get(sourceReader.data.session,'sys_source-help'));
    assert.equal(f.company.e.store.list('remote-read-call').length,0);
  }finally{await f.close();}
});
test('lost first source output retries current reading across expiry before a proposed new operation',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'})),previous=globalThis.fetch;let lost=true;
    globalThis.fetch=async(input,init)=>{const response=await previous(input,init);if(String(input)===f.cconfig.endpoint&&lost){lost=false;await response.text();throw Error('fictional lost response');}return response;};
    assert.equal((await read(client,c)).isError,true);assert.equal(f.company.e.store.list('remote-reader').length,1);
    f.advance(1800);
    const result=await client.call({command:'find',context:c,arguments:{memoir:'company',query:'must not run'}});
    assert.match(text(result),/withheld/);assert.doesNotMatch(text(result),/SOURCE METHOD/);assert.match(text(result),/Retried the earlier read/);
    const attempts=f.traffic.filter(t=>t.server==='company');assert.equal(attempts.length,2);assert.deepEqual(attempts[0].body,attempts[1].body);assert.notEqual(attempts[0].proof,attempts[1].proof);
    assert.equal(f.company.e.store.list('remote-read-call').length,0);
  }finally{await f.close();}
});
test('repeated expiry in one operation stops after one renewal; next call recovers the same read',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));assert.match(text(await read(client,c)),/SOURCE METHOD/);
    const original=f.company.e.pageFind.bind(f.company.e);f.company.e.pageFind=async(...args:any[])=>{const value=await (original as any)(...args);f.advance(1800);return value;};
    const result=await client.call({command:'find',context:c,arguments:{memoir:'company',query:'method'}});
    assert.match(text(result),/delegated_expired/);assert.equal(f.count('finance','delegated_authorize'),2);
    assert.equal(f.traffic.filter(t=>t.body.command==='find').length,2);
    f.company.e.pageFind=original;
    assert.match(text(await read(client,c)),/Retried the earlier find/);
    const attempts=f.traffic.filter(t=>t.body.command==='find');assert.deepEqual(attempts[0].body,attempts[2].body);
  }finally{await f.close();}
});
test('explicit account survives a colliding route, and same-name foreign identities are ambiguous',async()=>{
  const f=await fixture();try{
    f.fconfig.issuers[0].routes[0].name='finance';
    const client=f.client(),c=context(await client.call({command:'startup'}));
    assert.match(text(await read(client,c,'index','finance')),/# finance \/ index/);assert.equal(f.count('finance','delegated_authorize'),0);
    f.fconfig.issuers[0].routes=[{name:'shared',target:f.company.m.memoir,endpoint:f.cconfig.endpoint,grant:f.grant},{name:'shared',target:'different-source',endpoint:f.cconfig.endpoint,grant:id()}];
    const other=f.client(),cc=context(await other.call({command:'startup'}));assert.match(text(await read(other,cc,'index','shared')),/memoir_ambiguous/);assert.equal(f.count('finance','delegated_authorize'),0);
  }finally{await f.close();}
});
test('private editor pages and cross-source handles cannot be opened through delegated reading',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c);
    const editor=f.company.e.memoir(f.company.e.memoir(f.company.m.memoir).data.editor).data.index,p=f.company.e.store.get(editor)!;p.data.body='PRIVATE EDITOR CANARY';p.data.revision=contentRevision(p.data);f.company.e.store.put(p);
    const denied=await read(client,c,editor);assert.equal(denied.isError,true);assert.doesNotMatch(text(denied),/PRIVATE EDITOR CANARY/);
    const n=f.count('company');assert.match(text(await client.call({command:'source_read',context:c,arguments:{memoir:'company',source:'other/0123456789abcdef/s-aaaaaa'}})),/remote_context_scope/);assert.equal(f.count('company'),n);
  }finally{await f.close();}
});
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>resolve=r);return {promise,resolve};}
function deadlineClock(t:any){let now=0;t.mock.method(performance,'now',()=>now);t.mock.timers.enable({apis:['setTimeout']});return async(ms:number)=>{now+=ms;t.mock.timers.tick(ms);await nextTurn();};}
test('late acquisition is not admitted after timeout and never starts source traffic',async t=>{
  const f=await fixture();try{
    const held=deferred<any>(),entered=deferred<void>();let late:any,delay=true;
    const root:CommandBackend={contract:s=>f.backend.contract(s),command:(r,s)=>f.backend.command(r,s),authorize:async(r,k,at,s)=>{
      const result=await f.backend.authorize(r,k,at,s);if(delay){late=result;entered.resolve();return held.promise;}return result;
    }};
    const client=f.client([],root),c=context(await client.call({command:'startup'})),advance=deadlineClock(t);
    const pending=read(client,c);await entered.promise;await advance(5000);assert.match(text(await pending),/connection_timeout/);assert.equal(f.count('company'),0);
    held.resolve(late);await nextTurn();assert.equal(f.count('company'),0);
    assert.match(text(await read(client,c,'index','finance')),/# finance \/ index/);
    delay=false;const recovered=await read(client,c);assert.match(text(recovered),/SOURCE METHOD/);assert.equal(f.count('finance','delegated_authorize'),2,'late authorization was not cached');
  }finally{await f.close();}
});
test('acquisition and source exchange share one deadline; late source packet is not admitted and pending input retries',async t=>{
  const f=await fixture();try{
    const issue=deferred<any>(),issuing=deferred<void>();let authorization:any;
    const root:CommandBackend={contract:s=>f.backend.contract(s),command:(r,s)=>f.backend.command(r,s),authorize:async(r,k,at,s)=>{authorization=await f.backend.authorize(r,k,at,s);issuing.resolve();return issue.promise;}};
    const client=f.client([],root),c=context(await client.call({command:'startup'}));
    const source=deferred<Response>(),reading=deferred<void>(),previous=globalThis.fetch;let late:Response|undefined;
    globalThis.fetch=async(input,init)=>{const result=await previous(input,init);if(String(input)===f.cconfig.endpoint){late=result;reading.resolve();return source.promise;}return result;};
    const advance=deadlineClock(t),pending=read(client,c);await issuing.promise;await advance(4000);issue.resolve(authorization);await reading.promise;await advance(1000);
    assert.match(text(await pending),/connection_timeout/);source.resolve(late!);await nextTurn();
    globalThis.fetch=previous;
    const recovered=await client.call({command:'find',context:c,arguments:{memoir:'company',query:'new work'}});assert.match(text(recovered),/withheld/);assert.doesNotMatch(text(recovered),/SOURCE METHOD/);assert.match(text(recovered),/Retried the earlier read/);
    const attempts=f.traffic.filter(t=>t.server==='company');assert.equal(attempts.length,2);assert.deepEqual(attempts[0].body,attempts[1].body);
  }finally{await f.close();}
});
test('generic source401 and issuer unavailability never cause automatic renewal loops',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c);
    const previous=globalThis.fetch,n=f.count('finance','delegated_authorize');
    globalThis.fetch=async(input,init)=>String(input)===f.cconfig.endpoint?new Response(JSON.stringify({error:'unauthorized'}),{status:401}):previous(input,init);
    assert.equal((await read(client,c)).isError,true);assert.equal(f.count('finance','delegated_authorize'),n);
    globalThis.fetch=previous;assert.match(text(await read(client,c)),/Retried the earlier read/);
    f.advance(1800);globalThis.fetch=async(input,init)=>String(input)===f.fconfig.endpoint?Promise.reject(Error('issuer offline')):previous(input,init);
    const companyCalls=f.count('company');assert.equal((await read(client,c)).isError,true);assert.equal(f.count('company'),companyCalls);
  }finally{await f.close();}
});
// Retired physical shared-Store story; current native protection owners are recorded in closure evidence.

test('source still executing after timeout refuses concurrent work; pending input retries after expiry',{timeout:60_000},async t=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));assert.match(text(await read(client,c)),/SOURCE METHOD/);
    const original=f.company.e.pageFind.bind(f.company.e),search=deferred<any>(),entered=deferred<void>();let found:any;
    f.company.e.pageFind=async(...args:any[])=>{found=await (original as any)(...args);entered.resolve();return search.promise;};
    const advance=deadlineClock(t),pending=client.call({command:'find',context:c,arguments:{memoir:'company',query:'method'}});
    await Promise.race([entered.promise,pending.then(result=>assert.fail('Find completed before entering its source hook: '+text(result)))]);
    await advance(5000);assert.match(text(await pending),/connection_timeout/);
    assert.equal((await read(client,c)).isError,true);assert.equal(f.count('finance','delegated_authorize'),1);
    search.resolve(found);await nextTurn();await nextTurn();assert.equal(f.company.e.store.list('remote-read-call').length,0);
    f.advance(1800);const recovered=await read(client,c);assert.match(text(recovered),/Retried the earlier find/);
    const searches=f.traffic.filter(t=>t.body.command==='find');assert.equal(searches.length,3);assert.deepEqual(searches[0].body,searches[2].body);
  }finally{await f.close();}
});
test('distinct participants for one memoir refuse; aliases and route rename preserve source identity',async()=>{
  const f=await fixture();try{
    const second=f.company.e.createAccount(f.company.m.memoir,'Second fictional reader'),backend=new HttpCommandBackend(f.cconfig.endpoint,second.token);
    const conflict=f.client([{name:'company-one',backend:f.companyBackend},{name:'company-two',backend}]);assert.match(text(await conflict.call({command:'startup'})),/participant_conflict/);
    const client=f.client([{name:'company-one',backend:f.companyBackend},{name:'company-two',backend:f.companyBackend}]),c=context(await client.call({command:'startup'}));
    assert.match(text(await read(client,c,'method','company-two')),/SOURCE METHOD/);assert.equal(f.count('finance','delegated_authorize'),0);
    const inherited=f.client(),cc=context(await inherited.call({command:'startup'}));await read(inherited,cc);
    const readers=f.company.e.store.list('remote-reader').length;
    f.fconfig.issuers[0].routes[0].name='renamed';await read(inherited,cc,'index','finance');
    assert.match(text(await read(inherited,cc,'method','renamed')),/SOURCE METHOD/);assert.equal(f.company.e.store.list('remote-reader').length,readers);
    f.fconfig.issuers[0].routes[0].target='different-identity';await read(inherited,cc,'index','finance');
    assert.match(text(await read(inherited,cc,'index','renamed')),/memoir_ambiguous/);
    revokeDelegatedReading(f.company.e,f.grant);assert.equal((await read(inherited,cc)).isError,true);
  }finally{await f.close();}
});
test('wrong source response identity refuses without losing the immutable pending read',async()=>{
  const f=await fixture();try{
    for(const field of ['target','requestId']){
      const client=f.client(),c=context(await client.call({command:'startup'})),previous=globalThis.fetch;let tamper=true;
      globalThis.fetch=async(input,init)=>{const response=await previous(input,init);if(String(input)===f.cconfig.endpoint&&tamper){tamper=false;const packet=await response.json() as any;packet.result[field]='wrong';return new Response(JSON.stringify(packet),{status:200});}return response;};
      const first=f.count('company');assert.match(text(await read(client,c)),/invalid_backend_response/);
      const recovered=await client.call({command:'find',context:c,arguments:{memoir:'company',query:'must not execute'}});assert.match(text(recovered),/withheld/);assert.doesNotMatch(text(recovered),/SOURCE METHOD/);assert.match(text(recovered),/Retried the earlier read/);
      const attempts=f.traffic.filter(t=>t.server==='company').slice(first);assert.deepEqual(attempts[0].body,attempts[1].body);
      globalThis.fetch=previous;
    }
  }finally{await f.close();}
});
test('unsupported protocol metadata never establishes account identities or source routes',async()=>{
  const f=await fixture();try{
    const unknown:CommandBackend={contract:async()=>({api:'99' as any,teaching:'a'.repeat(64),identity:'unrelated-home',routes:[{name:'injected',issuer:'unrelated-home',target:'other',endpoint:f.cconfig.endpoint,grant:'other'}]}),command:async()=>{throw Error('must not run');}};
    const client=f.client([{name:'unknown',backend:unknown,startup:false}]),c=context(await client.call({command:'startup'}));
    assert.match(text(await read(client,c)),/connection_identity/);assert.equal(f.count('finance','delegated_authorize'),0);
    assert.match(text(await read(client,c,'index','injected')),/memoir_required/);
    assert.match(text(await read(client,c,'index','finance')),/# finance \/ index/);
  }finally{await f.close();}
});

test('delegated editorial-rule documents preserve complete Markdown without page or system credit',async()=>{
 const f=await fixture();try{
  const page=f.target,rules={thisPage:'Keep this source-local explanation.',everythingBelow:'Keep source qualifications.'};
  f.company.e.store.put(row('companion',`companion:${page}`,f.company.m.memoir,{page,revision:'rev_'+'a'.repeat(32),text:'# This page\n\nKeep this source-local explanation.\n\n# Everything below\n\nKeep source qualifications.',rules},'',page));
  const client=f.client(),c=context(await client.call({command:'startup'}));
  const result=await client.call({command:'read',context:c,arguments:{memoir:'company',page:'method',document:'editorial-rules'}});
  assert.equal(result.isError,undefined,text(result));assert.match(text(result),/# This page/);assert.match(text(result),/source qualifications/);assert.doesNotMatch(text(result),/SOURCE METHOD/);
  const session=f.company.e.store.list('remote-reader')[0].data.session;
  assert.equal(f.company.e.store.db.prepare('SELECT 1 FROM credits WHERE session=? AND page=?').get(session,page),undefined);
  assert.equal((await readOne(client,c)).isError,true,'Rules cannot bypass ordinary page preparation.');
 }finally{await f.close();}
});
