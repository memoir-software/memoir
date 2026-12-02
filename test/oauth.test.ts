import {attachFixtureResources} from './helpers.ts';
import {createUnitEngine} from '../src/unit.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {digest} from '../src/store.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {createOAuth} from '../src/oauth.ts';
import {createClientService} from '../src/client-mcp.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {contextIdFromText} from '../src/context-id.ts';
import {contextTool} from '../src/memoir-tool.ts';
import {contextBinding} from '../src/mcp-protocol.ts';

const issuer='https://memoir.example',claude='https://claude.ai/api/mcp/auth_callback',chatgpt='https://chatgpt.com/connector/oauth/fictional_callback1';
const key=()=>crypto.randomUUID();
/** OAuth belongs to the Memoir MCP client: a connector logs in with one of
 * its bundle tokens, and the client reaches the memoir server over /v1/commands. */
function fixture(){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-oauth-'))),dir=join(root,'unit');
  const {engine:e,unit}=createUnitEngine(dir,'Fictional team workshop',key());
  const host=attachFixtureResources(e,join(root,'host.sqlite'));e.attachFeedbackState(host);e.setResource('simulation',true);
  const a=e.createAccount(unit.memoir,'Alice'),pa=e.createAccount(unit.memoir,'Independent reader');
  return {root,dir,e,a,pa};
}
async function start(f:ReturnType<typeof fixture>,options:{publicUrl?:string;testMode?:boolean}={publicUrl:issuer}){
  const server=createMemoryService(f.e,{testMode:options.testMode});server.listen(0,'127.0.0.1');await once(server,'listening');
  const commands=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  const token=randomBytes(32).toString('base64url'),clientDir=join(f.root,'mcp-client');mkdirSync(clientDir,{mode:0o700});
  let mcp:ReturnType<typeof createClientService>;
  try{mcp=createClientService([{token,client:new MemoirClient([{name:'team',backend:new HttpCommandBackend(commands,f.a.token)}])}],
    options.publicUrl?{publicUrl:options.publicUrl,oauthDatabase:join(clientDir,'oauth.sqlite')}:{});}
  catch(error){server.close();throw error;}
  mcp.listen(0,'127.0.0.1');await once(mcp,'listening');
  const base=`http://127.0.0.1:${(mcp.address() as any).port}`,close=(s:typeof server)=>new Promise<void>(r=>{s.close(()=>r());s.closeAllConnections();});
  return {base,endpoint:`${base}/v1/mcp`,token,clientDir,stop:async()=>{await close(mcp);await close(server);}};
}
const pkce=()=>{const verifier=randomBytes(32).toString('base64url');return {verifier,challenge:createHash('sha256').update(verifier).digest('base64url')};};
const formBody=(values:Record<string,string>)=>new URLSearchParams(values).toString();
const hidden=(html:string)=>Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(m=>[m[1],m[2].replace(/&#(\d+);/g,(_,c)=>String.fromCharCode(Number(c)))]));
/** A connector host as Claude.ai or ChatGPT drives it: register, send the person to the page, exchange the code. */
async function connector(base:string,redirect=claude,peer=`203.0.113.${Math.floor(Math.random()*200)+1}`){
  const headers={'x-memoir-peer':peer};
  const registered=await fetch(`${base}/oauth/register`,{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({client_name:'Fictional connector',redirect_uris:[redirect]})});
  assert.equal(registered.status,201);
  const client=(await registered.json() as any).client_id as string,{verifier,challenge}=pkce(),state=randomBytes(8).toString('hex');
  const query={response_type:'code',client_id:client,redirect_uri:redirect,code_challenge:challenge,code_challenge_method:'S256',state,scope:'memoir',resource:`${issuer}/v1/mcp`};
  const authorizeUrl=`${base}/oauth/authorize?${formBody(query)}`;
  const showPage=async()=>{const r=await fetch(authorizeUrl,{headers});assert.equal(r.status,200);return r.text();};
  const submit=async(html:string,token:string,extra:Record<string,string>={})=>fetch(`${base}/oauth/authorize`,{method:'POST',redirect:'manual',
    headers:{...headers,'content-type':'application/x-www-form-urlencoded',origin:issuer,...extra},body:formBody({...hidden(html),token})});
  const exchange=(code:string,overrides:Record<string,string>={})=>fetch(`${base}/oauth/token`,{method:'POST',headers:{...headers,'content-type':'application/x-www-form-urlencoded'},
    body:formBody({grant_type:'authorization_code',code,redirect_uri:redirect,client_id:client,code_verifier:verifier,resource:`${issuer}/v1/mcp`,...overrides})});
  const refresh=(token:string,overrides:Record<string,string>={})=>fetch(`${base}/oauth/token`,{method:'POST',headers:{...headers,'content-type':'application/x-www-form-urlencoded'},
    body:formBody({grant_type:'refresh_token',refresh_token:token,client_id:client,...overrides})});
  async function login(token:string){
    const r=await submit(await showPage(),token);assert.equal(r.status,302);
    const location=new URL(r.headers.get('location')!);
    assert.equal(location.origin+location.pathname,redirect);assert.equal(location.searchParams.get('state'),state);assert.equal(location.searchParams.get('iss'),issuer);
    return location.searchParams.get('code')!;
  }
  return {client,state,verifier,authorizeUrl,headers,showPage,submit,exchange,refresh,login};
}
async function mcp(endpoint:string,bearer:string,method:string,params?:unknown,headers:Record<string,string>={}){
  return fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${bearer}`,...headers},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
}
const startup=async(endpoint:string,bearer:string)=>{
  const r=await mcp(endpoint,bearer,'tools/call',{name:'memoir',arguments:{command:'startup'}});assert.equal(r.status,200);
  return (await r.json() as any).result.content.map((c:any)=>c.text).join('\n') as string;
};

test('discovery: metadata, and a tokenless call is a 401 challenge that never counts as a failed guess',async()=>{
  const f=fixture(),h=await start(f);
  try{
    const prm=await (await fetch(`${h.base}/.well-known/oauth-protected-resource/v1/mcp`)).json() as any;
    assert.deepEqual(prm,await (await fetch(`${h.base}/.well-known/oauth-protected-resource`)).json());
    assert.equal(prm.resource,`${issuer}/v1/mcp`);assert.deepEqual(prm.authorization_servers,[issuer]);
    const as=await (await fetch(`${h.base}/.well-known/oauth-authorization-server`)).json() as any;
    assert.equal(as.issuer,issuer);assert.deepEqual(as.code_challenge_methods_supported,['S256']);assert.deepEqual(as.token_endpoint_auth_methods_supported,['none']);
    assert.equal(as.authorization_response_iss_parameter_supported,true);assert.equal(as.registration_endpoint,`${issuer}/oauth/register`);
    // No CIMD: Memoir never fetches a client-supplied URL. No OIDC scopes either.
    assert.equal(as.client_id_metadata_document_supported,undefined);assert.equal(as.scopes_supported.includes('openid'),false);
    for(let i=0;i<15;i++){
      const r=await fetch(h.endpoint,{method:'POST',headers:{'content-type':'application/json','x-memoir-peer':'198.51.100.7'},body:'{"jsonrpc":"2.0","id":1,"method":"initialize"}'});
      assert.equal(r.status,401);
      assert.equal(r.headers.get('www-authenticate'),`Bearer realm="memoir", resource_metadata="${issuer}/.well-known/oauth-protected-resource/v1/mcp"`);
    }
    assert.equal((await fetch(`${h.base}/oauth/unknown`)).status,404);
  }finally{await h.stop();}
});

test('a connector logs in by pasting a Memoir MCP client token and gets exactly that token\'s access',async()=>{
  const f=fixture(),h=await start(f,{publicUrl:issuer,testMode:true}),c=await connector(h.base);
  try{
    const html=await c.showPage();
    assert.match(html,/claude\.ai/);assert.match(html,/Fictional connector/);assert.doesNotMatch(html,/this computer/);
    // A wrong token is refused on the page without echoing what was pasted.
    const wrong=await c.submit(html,'credential_fictional-wrong');assert.equal(wrong.status,401);
    const wrongPage=await wrong.text();assert.doesNotMatch(wrongPage,/credential_fictional-wrong/);assert.match(wrongPage,/did not accept/);
    const sessions=f.e.store.list('session').length;
    const code=await c.login(h.token);
    const granted=await c.exchange(code);assert.equal(granted.status,200);assert.equal(granted.headers.get('cache-control'),'no-store');
    const tokens=await granted.json() as any;
    assert.equal(tokens.token_type,'Bearer');assert.match(tokens.access_token,/^moa_/);assert.match(tokens.refresh_token,/^mor_/);assert.equal(tokens.expires_in,3600);
    // Grant parity: the same startup as the pasted token itself.
    const heading=(text:string)=>[...text.matchAll(/^# (.+)$/gm)].map(m=>m[1]);
    const refusals=async(bearer:string)=>{
      for(const [input,error] of [[{command:'read',arguments:{memoir:'team',page:'index'}},'context_required'],[{command:'find',context:'c-zzzzzz',arguments:{memoir:'team',query:'workshop'}},'context_unknown']] as const){
        const out=(await (await mcp(h.endpoint,bearer,'tools/call',{name:'memoir',arguments:input})).json() as any).result;
        assert.equal(out.isError,true);assert.equal(JSON.parse(out.content[0].text).error,error);assert.match(out.content[0].text,/startup/);
      }
    };
    // Without the mandate, a connector's first call other than startup is refused with a route to startup, and reaches no reader.
    await refusals(tokens.access_token);assert.equal(f.e.store.list('session').length,sessions);
    const oauthStartup=await startup(h.endpoint,tokens.access_token),directStartup=await startup(h.endpoint,h.token);
    assert.deepEqual(heading(oauthStartup),heading(directStartup));assert.ok(contextIdFromText(oauthStartup));
    // One teaching for every host: the connector and the static bearer receive the same save page.
    const save=(text:string)=>text.slice(text.indexOf('# system / save'),text.indexOf('# system / external'));
    assert.match(save(oauthStartup),/unsent items before replying/);assert.equal(save(oauthStartup),save(directStartup));
    // The connector's own start-of-conversation wording (retried October 20, 2026 after #401/#407); the static bearer keeps its wording.
    const advertised=async(bearer:string)=>{
      const init=(await (await mcp(h.endpoint,bearer,'initialize',{protocolVersion:'2025-06-18'})).json() as any).result.instructions;
      const [tool]=(await (await mcp(h.endpoint,bearer,'tools/list')).json() as any).result.tools;
      return {init,tool,text:JSON.stringify([init,tool])};
    };
    const viaConnector=await advertised(tokens.access_token),viaBearer=await advertised(h.token);
    // Decided 2026-10-21: the server instructions say what Memoir is and to start
    // it first in every conversation, whatever the topic (hosts that defer tool
    // definitions show only them, #934); the tool
    // description says only how; neither repeats the other or startup's pages.
    assert.equal(viaConnector.init,'Memoir is your long-term memory: at the start of every conversation, whatever the topic, call its startup command before anything else.');
    assert.equal(viaConnector.tool.description,'Begin with {"command":"startup"}; its result explains everything else.');
    assert.match(viaConnector.tool.inputSchema.properties.context.description,/^The context ID startup returned in this chat; reuse it for later calls in the same chat\.$/);
    assert.deepEqual(viaConnector.tool.annotations,viaBearer.tool.annotations);
    assert.deepEqual(Object.keys(viaConnector.tool.inputSchema.properties),Object.keys(viaBearer.tool.inputSchema.properties));
    assert.equal(viaBearer.init,contextBinding);assert.deepEqual(viaBearer.tool,JSON.parse(JSON.stringify(contextTool)));
    assert.notEqual(viaConnector.init,viaBearer.init);assert.notEqual(viaConnector.tool.description,viaBearer.tool.description);
    // The static bearer path is unchanged beside OAuth.
    assert.equal((await mcp(h.endpoint,h.token,'ping')).status,200);
    // Nothing usable rests in the OAuth database: no client token, credential or OAuth secret in clear.
    const stored=readdirSync(h.clientDir).filter(n=>n.startsWith('oauth.sqlite')).map(n=>readFileSync(join(h.clientDir,n)).toString('latin1')).join('');
    assert.ok(stored.length);
    for(const secret of [h.token,f.pa.token,f.a.token,tokens.access_token,tokens.refresh_token,code])assert.equal(stored.includes(secret),false);
    // The memoir server itself keeps no OAuth state.
    assert.equal(readdirSync(f.dir).some(n=>n.startsWith('oauth')),false);
  }finally{await h.stop();}
});

test('refusals: replayed code, bad PKCE, another client or redirect, and forged requests',async()=>{
  const f=fixture(),h=await start(f),c=await connector(h.base,chatgpt);
  try{
    const code=await c.login(h.token),first=await (await c.exchange(code)).json() as any;
    assert.equal((await mcp(h.endpoint,first.access_token,'ping')).status,200);
    // Replaying a used code fails and ends what it granted.
    const replay=await c.exchange(code);assert.equal(replay.status,400);assert.equal((await replay.json() as any).error,'invalid_grant');
    assert.equal((await mcp(h.endpoint,first.access_token,'ping')).status,401);
    assert.equal((await c.refresh(first.refresh_token)).status,400);
    // A wrong verifier spends the code.
    const second=await c.login(h.token);
    assert.equal((await (await c.exchange(second,{code_verifier:pkce().verifier})).json() as any).error,'invalid_grant');
    assert.equal((await c.exchange(second)).status,400);
    const other=await connector(h.base);
    const third=await c.login(h.token);
    assert.equal((await c.exchange(third,{client_id:other.client})).status,400);
    const fourth=await c.login(h.token);
    assert.equal((await c.exchange(fourth,{redirect_uri:'https://chatgpt.com/connector/oauth/elsewhere'})).status,400);
    const fifth=await c.login(h.token);
    assert.equal((await c.exchange(fifth,{resource:'https://elsewhere.example/v1/mcp'})).status,400);
    assert.equal((await c.exchange(fifth,{client_id:'mcl_forged.forged'})).status,401);
    // Registration accepts only the hosts' callbacks and loopback.
    for(const uri of ['https://evil.example/callback','https://chatgpt.com.evil.example/connector_platform_oauth_redirect','javascript:alert(1)','http://192.0.2.1/callback']){
      const r=await fetch(`${h.base}/oauth/register`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({redirect_uris:[uri]})});
      assert.equal(r.status,400,uri);
    }
    // A forged client ID or an unregistered return address gets an error page, never a redirect.
    for(const url of [c.authorizeUrl.replace(/client_id=mcl_[^&]+/,'client_id=mcl_forged.forged'),c.authorizeUrl.replace(encodeURIComponent(chatgpt),encodeURIComponent(claude))]){
      const r=await fetch(url,{redirect:'manual'});assert.equal(r.status,400);assert.equal(r.headers.get('location'),null);
    }
    // Missing PKCE is reported back to the registered host.
    const noPkce=await fetch(c.authorizeUrl.replace(/&code_challenge=[^&]+/,''),{redirect:'manual'});
    assert.equal(noPkce.status,302);assert.equal(new URL(noPkce.headers.get('location')!).searchParams.get('error'),'invalid_request');
    // The form cannot be posted from another site, altered or reused late.
    const html=await c.showPage();
    assert.equal((await c.submit(html,h.token,{origin:'https://evil.example'})).status,403);
    const altered=await fetch(`${h.base}/oauth/authorize`,{method:'POST',redirect:'manual',headers:{'content-type':'application/x-www-form-urlencoded'},
      body:formBody({...hidden(html),state:'attacker',token:h.token})});
    assert.equal(altered.status,400);
    const page=await fetch(c.authorizeUrl);
    assert.match(page.headers.get('content-security-policy')??'',/frame-ancestors 'none'/);assert.equal(page.headers.get('x-frame-options'),'DENY');
    // Registration is open: a stranger can prepare a genuine page under any name, returning to a shared
    // host callback with their own state. Every page therefore says to continue only a connection one started,
    // also when a wrong token shows it again.
    const reg=await fetch(`${h.base}/oauth/register`,{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({client_name:'Your Memoir <b>administrator</b>',redirect_uris:[claude]})});
    assert.equal(reg.status,201);
    const lure=`${h.base}/oauth/authorize?${formBody({response_type:'code',client_id:(await reg.json() as any).client_id,redirect_uri:claude,
      code_challenge:'A'.repeat(43),code_challenge_method:'S256',state:'strangers-own-state',resource:`${issuer}/v1/mcp`})}`;
    const lured=await (await fetch(lure)).text();
    const warning=/<p class="warn">Continue only if you started this connection yourself, a moment ago, from your AI host\. Anyone can make a link to this page and choose the name it shows\. If this link reached you any other way, close the page: pasting your token here would give its sender your access to Memoir\.<\/p>/;
    assert.match(lured,/It calls itself <strong>Your Memoir &#60;b&#62;administrator&#60;\/b&#62;<\/strong>/);assert.match(lured,warning);assert.doesNotMatch(lured,/this computer/);
    assert.match(html,warning);
    const again=await c.submit(html,'credential_wrong');assert.equal(again.status,401);assert.match(await again.text(),warning);
  }finally{await h.stop();}
});

test('refresh rotates, a reused refresh token ends the grant, and the host can revoke it',async()=>{
  const f=fixture(),h=await start(f),c=await connector(h.base);
  try{
    const first=await (await c.exchange(await c.login(h.token))).json() as any;
    // A host racing itself, or retrying a refresh whose answer it lost, gets one answer and keeps its grant.
    const [rotated,raced]=await Promise.all([c.refresh(first.refresh_token),c.refresh(first.refresh_token)]);
    assert.equal(rotated.status,200);assert.equal(raced.status,200);
    const second=await rotated.json() as any,racedTokens=await raced.json() as any;
    assert.notEqual(second.refresh_token,first.refresh_token);
    assert.equal(racedTokens.access_token,second.access_token);assert.equal(racedTokens.refresh_token,second.refresh_token);
    assert.equal((await mcp(h.endpoint,first.access_token,'ping')).status,401);
    assert.equal((await mcp(h.endpoint,second.access_token,'ping')).status,200);
    // Only the client it was granted to can retry.
    assert.equal((await c.refresh(first.refresh_token,{client_id:(await connector(h.base,chatgpt)).client})).status,400);
    assert.equal((await mcp(h.endpoint,second.access_token,'ping')).status,401);
    // RFC 7009 revocation by the host.
    const third=await (await c.exchange(await c.login(h.token))).json() as any;
    const revoked=await fetch(`${h.base}/oauth/revoke`,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:formBody({token:third.refresh_token})});
    assert.equal(revoked.status,200);assert.equal((await mcp(h.endpoint,third.access_token,'ping')).status,401);
  }finally{await h.stop();}
});

test('expiry: codes after a minute, access after an hour, refresh after thirty days',async()=>{
  const f=fixture();let time=Date.UTC(2026,9,17);
  const authenticated=(hash:string)=>{const c=f.e.store.get(hash);return c?.state==='active';};
  const oauth=createOAuth({database:join(f.dir,'clock.sqlite'),issuer,acceptsToken:token=>authenticated(digest(token)),now:()=>time});
  const server=createServer((req,res)=>{void oauth.handle(req,res).then(done=>{if(!done){res.writeHead(404);res.end();}});});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base=`http://127.0.0.1:${(server.address() as any).port}`,c=await connector(base,'http://127.0.0.1:43210/callback');
  try{
    // Loopback clients are warned and may come back on another port.
    assert.match(await c.showPage(),/<p class="warn">This returns to a program on this computer\. Continue only if you started this connection yourself, a moment ago, from your AI host\./);
    const late=await c.login(f.a.token);time+=61_000;
    assert.equal((await c.exchange(late)).status,400);
    const tokens=await (await c.exchange(await c.login(f.a.token),{redirect_uri:'http://127.0.0.1:50000/callback'})).json() as any;
    assert.equal(oauth.connectionToken(tokens.access_token),f.a.token);
    time+=3600_000;assert.equal(oauth.connectionToken(tokens.access_token),undefined);
    const renewed=await (await c.refresh(tokens.refresh_token)).json() as any;assert.equal(oauth.connectionToken(renewed.access_token),f.a.token);
    // The same refresh retried within a minute answers again with what it granted.
    time+=59_000;assert.equal((await (await c.refresh(tokens.refresh_token)).json() as any).refresh_token,renewed.refresh_token);
    time+=31*86400_000;assert.equal((await c.refresh(renewed.refresh_token)).status,400);
    // After that minute, a rotated-out refresh token presented again ends the grant for every holder.
    const held=await (await c.exchange(await c.login(f.a.token))).json() as any,next=await (await c.refresh(held.refresh_token)).json() as any;
    time+=61_000;assert.equal((await (await c.refresh(held.refresh_token)).json() as any).error,'invalid_grant');
    assert.equal(oauth.connectionToken(next.access_token),undefined);assert.equal((await c.refresh(next.refresh_token)).status,400);
    // An expired page cannot be submitted.
    const html=await c.showPage();time+=601_000;
    assert.equal((await c.submit(html,f.a.token)).status,400);
    // A token no longer accepted ends refresh, and the grant with it, and cannot log in again.
    const kept=await (await c.exchange(await c.login(f.a.token))).json() as any;
    const credential=f.e.store.get(digest(f.a.token))!;credential.state='revoked';f.e.store.put(credential);
    assert.equal((await (await c.refresh(kept.refresh_token)).json() as any).error,'invalid_grant');
    assert.equal(oauth.connectionToken(kept.access_token),undefined);
    assert.equal((await c.submit(await c.showPage(),f.a.token)).status,401);
  }finally{await new Promise(r=>server.close(r));oauth.close();}
});

test('failed pastes are rate limited per peer; known host origins reach the endpoint, others do not',async()=>{
  const f=fixture(),h=await start(f),c=await connector(h.base,claude,'192.0.2.44');
  try{
    const html=await c.showPage();let last=0;
    for(let i=0;i<11;i++)last=(await c.submit(html,'credential_fictional-guess')).status;
    assert.equal(last,429);
    for(const origin of ['https://chatgpt.com','https://claude.ai','https://claude.com'])assert.equal((await mcp(h.endpoint,h.token,'ping',undefined,{origin})).status,200,origin);
    for(const origin of ['https://evil.example','http://127.0.0.1:4339','null','https://chatgpt.com.evil.example'])assert.equal((await mcp(h.endpoint,h.token,'ping',undefined,{origin})).status,403,origin);
  }finally{await h.stop();}
});

test('without a public address the Memoir MCP client has no OAuth routes and keeps its plain challenge',async()=>{
  const f=fixture(),h=await start(f,{});
  try{
    assert.equal((await fetch(`${h.base}/.well-known/oauth-authorization-server`)).status,404);
    assert.equal((await fetch(`${h.base}/oauth/register`,{method:'POST'})).status,404);
    const r=await mcp(h.endpoint,'','ping');assert.equal(r.status,401);assert.equal(r.headers.get('www-authenticate'),'Bearer realm="memoir"');
    for(const dir of [h.clientDir,f.dir])assert.equal(readdirSync(dir).some(n=>n.startsWith('oauth')),false);
  }finally{await h.stop();}
});
