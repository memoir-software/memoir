/** Small converted-unit protocol regression, not whole-installation restoration. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,readFileSync,rmSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createHash,randomBytes} from 'node:crypto';
import type {Server} from 'node:http';
import {releasedStorage} from './released-storage.ts';
import {row} from '../src/store.ts';
import {ruleDocument} from '../src/editorial-rule-document.ts';
import {convertLegacyUnit} from '../src/legacy-unit-conversion.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {changeUnitAccess} from '../src/unit-access.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {changeClientConfiguration} from '../src/local-client-config.ts';
import {loadClientConfiguration} from '../src/client-config.ts';
import {createClientService} from '../src/client-mcp.ts';
import {preparedClientContext} from './client-startup.ts';

const issuer='https://fictional-converted-mcp-client.example',redirect='https://claude.ai/api/mcp/auth_callback';
const sha=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
const text=(r:any)=>r.content.map((c:any)=>c.text??'').join('\n');
const error=(r:any)=>JSON.parse(text(r)).error;
const close=(server:Server)=>new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
async function listen(server:Server,port=0){server.listen(port,'127.0.0.1');await once(server,'listening');return `http://127.0.0.1:${(server.address() as any).port}`;}
const rpc=(base:string,token:string,method:string,params?:unknown)=>fetch(base+'/v1/mcp',{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
async function call(base:string,token:string,input:unknown){const r=await rpc(base,token,'tools/call',{name:'memoir',arguments:input});assert.equal(r.status,200);return (await r.json() as any).result;}
async function login(base:string,token:string){
  const registered=await fetch(base+'/oauth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_name:'Fictional converted-unit connector',redirect_uris:[redirect]})});
  assert.equal(registered.status,201);const id=(await registered.json() as any).client_id;
  const verifier=randomBytes(32).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url');
  const query=new URLSearchParams({response_type:'code',client_id:id,redirect_uri:redirect,code_challenge:challenge,code_challenge_method:'S256',resource:issuer+'/v1/mcp',state:'converted-unit'});
  const page=await(await fetch(base+'/oauth/authorize?'+query)).text();
  const hidden=Object.fromEntries([...page.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(m=>[m[1],m[2].replace(/&#(\d+);/g,(_,c)=>String.fromCharCode(Number(c)))]));
  const submitted=await fetch(base+'/oauth/authorize',{method:'POST',redirect:'manual',headers:{'content-type':'application/x-www-form-urlencoded',origin:issuer},body:new URLSearchParams({...hidden,token})});
  assert.equal(submitted.status,302);const location=new URL(submitted.headers.get('location')!);assert.equal(location.searchParams.get('state'),'converted-unit');
  const exchange=await fetch(base+'/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:id,redirect_uri:redirect,code:location.searchParams.get('code')!,code_verifier:verifier})});
  assert.equal(exchange.status,200);return {id,...await exchange.json() as any};
}
const refresh=(base:string,auth:any)=>fetch(base+'/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:auth.id,refresh_token:auth.refresh_token})});

test('imported memory uses fresh credentials through MCP client restart, configuration reload and backend revocation',async()=>{
  const x=releasedStorage(),{dir:root,m,store}=x,source=join(root,'snapshot.sqlite'),directory=join(root,'unit');
  // Deliberate fictional additions to raw released storage, before retaining it;
  // the released founding fixture itself has no ordinary/private source rows.
  for(const [scope,digit,content] of [[m.memoir,'8','EXACT ordinary calibration original.'],[m.manager,'9','EXACT PRIVATE EDITOR ORIGINAL.']])
    store.put(row('source','s_'+digit.repeat(32),scope,{description:'Fictional retained original',content,captured:'2026-11-13T00:00:00.000Z',origin:x.owner.account},x.owner.account));
  const retained=store.list('page').concat(store.list('revision'),store.list('retirement'),store.list('source')).filter(r=>[m.memoir,m.manager].includes(r.memoir));
  const history=store.db.prepare('SELECT * FROM history_order WHERE memoir IN (?,?) ORDER BY seq').all(m.memoir,m.manager);
  const oldOwnerName=store.get(x.owner.account)!.data.name;
  const omitted=store.list('account').concat(store.list('credential'),store.list('page').filter(r=>[m.guidance,m.writing].includes(r.memoir)));
  store.db.prepare('VACUUM INTO ?').run(source);store.close();chmodSync(source,0o600);const sourceBytes=readFileSync(source);
  const mapping={format:'memoir-memory-import-1',memoir:m.memoir,reviewedBy:'Fictional reviewer',reviewedAt:'2026-11-13T00:00:00.000Z',rationale:'Keep exact ordinary and editor knowledge with reliable history.',history:{mode:'preserve',rationale:'The released canonical history maps reliably.'},guidanceDisposition:'Old generic role guidance is obsolete; retain its useful current preservation policy in rules.',companions:[{page:m.index,rules:{thisPage:'Preserve qualified testimony and readable navigation.',everythingBelow:''}}],owner:{name:'New fictional owner',endpoint:'http://127.0.0.1:4321/v1/commands'}};
  const converted=convertLegacyUnit(source,sha(sourceBytes),directory,'convert',mapping);let e=converted.engine;
  const owner={account:converted.receipt.account!,token:JSON.parse(readFileSync(join(converted.directory,'connection.json'),'utf8')).token};
  const preserved=()=>{
    for(const original of retained){
      const imported=e.store.get(original.id)!;assert.ok(imported);
      if(original.kind==='source'){const {importedAttribution,...data}=imported.data;assert.equal(importedAttribution.submittedBy,original.actor);assert.equal(importedAttribution.submitterName,oldOwnerName);assert.deepEqual({...imported,data},original);}
      else assert.deepEqual(imported,original);
    }
    assert.deepEqual(e.store.db.prepare('SELECT * FROM history_order WHERE memoir IN (?,?) ORDER BY seq').all(m.memoir,m.manager),history);
    assert.equal(e.store.get('companion:'+m.index)!.data.text,ruleDocument(mapping.companions[0].rules));
    for(const old of omitted)assert.equal(e.store.get(old.id),undefined);
    for(const token of [x.owner.token,x.member.token,x.replacement.token,x.revoked.token])assert.throws(()=>e.connectionAccess(token));
    assert.deepEqual(readFileSync(source),sourceBytes);
  };
  assert.equal(e.store.list('account').length,1);assert.equal(e.store.list('grant').length,1);assert.equal(e.store.get('budget:'+m.memoir)!.data.balance,0);
  assert.deepEqual(converted.unit.archivalScopes,[]);assert.ok(converted.conversion.limitations.includes('old-access-funding-and-administrative-receipts-not-imported'));
  assert.equal(e.connectionAccess(owner.token).permission,'owner');preserved();
  let backend=createMemoryService(e),mcp:Server|undefined;
  try{
    const backendBase=await listen(backend),endpoint=backendBase+'/v1/commands',path=join(root,'mcp-client.json'),oauthDatabase=join(root,'oauth.sqlite');
    const granted=changeUnitAccess(directory,'grant-current-member',{operation:'grant',memoir:m.memoir,name:'New fictional participant',scope:null,endpoint,connection:'workshop'});
    const member={account:granted.credential,token:JSON.parse(readFileSync(granted.connection!,'utf8')).token};
    assert.equal(e.connectionAccess(member.token).permission,'ordinary');assert.notEqual(member.account,x.member.account);
    const tokens={owner:randomBytes(32).toString('base64url'),member:randomBytes(32).toString('base64url')};
    const configuration=(name:string)=>({publicUrl:issuer,oauthDatabase,bundles:[{token:tokens.owner,connections:[{name,endpoint,token:owner.token,identity:m.memoir}]},{token:tokens.member,connections:[{name,endpoint,token:member.token,identity:m.memoir}]}]});
    const initial={mode:'hosted' as const,expectedHash:null,configuration:configuration('workshop')};
    assert.equal(changeClientConfiguration(path,'install',initial).configuration,'installed');
    const start=async()=>{const config=loadClientConfiguration(path,true);mcp=createClientService(config.bundles!,config);return listen(mcp);};
    let base=await start();
    const auth={owner:await login(base,tokens.owner),member:await login(base,tokens.member)},contexts:Record<string,string>={};
    const read=async(role:'owner'|'member',name='workshop')=>call(base,auth[role].access_token,{command:'read',context:contexts[role],arguments:{memoir:name,page:'index'}});
    for(const role of ['owner','member'] as const){contexts[role]=await preparedClientContext({call:input=>call(base,auth[role].access_token,input)},['workshop']);assert.equal((await read(role)).isError,undefined);}
    const ordinarySource=retained.find(r=>r.kind==='source'&&r.memoir===m.memoir)!,privateSource=retained.find(r=>r.kind==='source'&&r.memoir===m.manager)!;
    const readSource=(source:string)=>call(base,auth.member.access_token,{command:'source_read',context:contexts.member,arguments:{memoir:'workshop',source}});
    const shown=await readSource(ordinarySource.id);assert.equal(shown.isError,undefined,text(shown));
    const evidence=JSON.parse(shown.content.find((part:any)=>part.text?.startsWith('{')).text);
    assert.equal(evidence.content,ordinarySource.data.content);assert.equal(evidence.contentSha256,sha(ordinarySource.data.content));assert.equal(evidence.importedAttribution.submitterName,oldOwnerName);
    const denied=await readSource(privateSource.id),unknown=await readSource('unknown');assert.equal(denied.isError,true);assert.deepEqual(denied,unknown);assert.doesNotMatch(text(denied),/EXACT PRIVATE EDITOR ORIGINAL/);
    const cross=await call(base,auth.member.access_token,{command:'read',context:contexts.owner,arguments:{memoir:'workshop',page:'index'}});assert.equal(error(cross),'context_unknown');
    await close(mcp!);mcp=undefined;await close(backend);e.close();e=openUnitEngine(directory);backend=createMemoryService(e);assert.equal(await listen(backend,Number(new URL(backendBase).port)),backendBase);base=await start();
    for(const role of ['owner','member'] as const){assert.equal((await read(role)).isError,undefined);const renewed=await refresh(base,auth[role]);assert.equal(renewed.status,200);auth[role]={id:auth[role].id,...await renewed.json() as any};}

    const changed={mode:'hosted' as const,expectedHash:sha(readFileSync(path)),configuration:configuration('renamed')};
    assert.equal(changeClientConfiguration(path,'rename',changed).configuration,'installed');
    assert.equal((await read('member')).isError,undefined,'configuration publication does not reload a service');
    const published=readFileSync(path);assert.equal(changeClientConfiguration(path,'install',initial).configuration,'superseded');assert.deepEqual(readFileSync(path),published);
    await close(mcp!);mcp=undefined;base=await start();
    for(const role of ['owner','member'] as const){
      assert.equal((await rpc(base,auth[role].access_token,'ping')).status,200,'MCP client OAuth remains bound to the unchanged login token');
      const renewed=await refresh(base,auth[role]);assert.equal(renewed.status,200);auth[role]={id:auth[role].id,...await renewed.json() as any};
      assert.equal(error(await read(role,'renamed')),'context_unknown','changed connections cannot reuse old reading contexts');
      contexts[role]=await preparedClientContext({call:input=>call(base,auth[role].access_token,{...input,arguments:{indexes:false}})},[]);
      const before=e.store.list('unsent_items').concat(e.store.list('batch'),e.store.list('publication'));
      const unprepared=await call(base,auth[role].access_token,{command:'contribute',context:contexts[role],arguments:{memoir:'renamed',text:'This must remain unsubmitted.',sources:'own account'}});assert.equal(error(unprepared),'memoir_preparation');
      assert.deepEqual(e.store.list('unsent_items').concat(e.store.list('batch'),e.store.list('publication')),before);
      assert.equal((await read(role,'renamed')).isError,undefined);
    }
    changeUnitAccess(directory,'revoke-member',{operation:'revoke',credential:member.account});
    assert.equal((await rpc(base,auth.member.access_token,'ping')).status,200,'backend revocation does not replace MCP client authentication');
    assert.equal(error(await read('member','renamed')),'connection_unavailable');assert.equal((await read('owner','renamed')).isError,undefined);
    await close(mcp!);mcp=undefined;base=await start();
    assert.equal(error(await read('member','renamed')),'connection_unavailable');assert.equal((await read('owner','renamed')).isError,undefined);
    assert.equal(e.connectionAccess(owner.token).account,owner.account);assert.throws(()=>e.connectionAccess(member.token));preserved();
  }finally{if(mcp)await close(mcp);await close(backend);e.close();rmSync(root,{recursive:true,force:true});}
});
