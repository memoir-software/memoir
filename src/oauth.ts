/** OAuth 2.1 front door for hosts that cannot send a static bearer (#385):
 * ChatGPT connectors and Claude.ai custom connectors. The person pastes an
 * existing Memoir connection token once on a Memoir page; the grant then
 * stands for exactly that token, so access, startup selection and revocation
 * stay those of its account credentials. No accounts, passwords or identity
 * provider. Dynamic client registration only: client IDs are signed, not
 * stored, and no remote client document is ever fetched. Public clients with
 * PKCE S256; refresh tokens rotate, and a rotated-out one presented again
 * after a minute's retry window ends the grant. The database holds only token
 * hashes and secrets sealed under live or just-replaced OAuth tokens, so the
 * file alone yields no usable credential. */
import {createCipheriv,createDecipheriv,createHash,createHmac,hkdfSync,randomBytes,timingSafeEqual} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {authPeer,createAuthFailures} from './mcp-auth-failures.ts';
import {mcpPath} from './mcp-protocol.ts';
import {digest} from './store.ts';

const accessMs=3600_000,refreshMs=30*86400_000,codeMs=60_000,formMs=600_000,keptCodeMs=600_000,retryMs=60_000,maxBody=16*1024;
const prefixes={access:'moa_',refresh:'mor_',code:'moc_',client:'mcl_'};
const secret=(prefix:string)=>prefix+randomBytes(32).toString('base64url');
const escape=(text:string)=>text.replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
/** Callbacks the supported hosts document; loopback for local clients, any port (RFC 8252). */
export function allowedRedirect(uri:string){
  let url:URL;try{url=new URL(uri);}catch{return false;}
  if(url.hash||url.username||url.password)return false;
  if(url.protocol==='http:')return ['localhost','127.0.0.1','[::1]'].includes(url.hostname)&&!url.search;
  return ['https://chatgpt.com/connector_platform_oauth_redirect','https://claude.ai/api/mcp/auth_callback','https://claude.com/api/mcp/auth_callback'].includes(uri)||
    /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/.test(uri);
}
const loopback=(uri:string)=>new URL(uri).protocol==='http:';
/** Loopback redirects match whatever port the client listens on now. */
const sameRedirect=(registered:string,given:string)=>registered===given||
  (loopback(registered)&&allowedRedirect(given)&&loopback(given)&&(()=>{const a=new URL(registered),b=new URL(given);return a.hostname===b.hostname&&a.pathname===b.pathname;})());

export interface OAuth {
  /** True when the request was an OAuth route and has been answered. */
  handle(req:IncomingMessage,res:ServerResponse):Promise<boolean>;
  /** The connection token an access token stands for, or undefined. */
  connectionToken(bearer:string):string|undefined;
  /** The 401 challenge that sends a host to discovery. */
  challenge:string;
  close():void;
}
export function createOAuth(options:{database:string;issuer:string;acceptsToken:(token:string)=>boolean;now?:()=>number}):OAuth {
  // The serving adapter owns token meaning and access. OAuth grants exactly
  // that token without requiring a memoir database or creating an account.
  const accepts=options.acceptsToken;
  const issuer=options.issuer.replace(/\/+$/,''),resource=issuer+mcpPath,now=options.now??Date.now;
  const origin=new URL(issuer).origin;
  const db=new DatabaseSync(options.database);
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value BLOB NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS codes (hash TEXT PRIMARY KEY, client TEXT NOT NULL, redirect TEXT NOT NULL, challenge TEXT NOT NULL,
      sealed BLOB NOT NULL, expires INTEGER NOT NULL, grant_id TEXT) STRICT;
    CREATE TABLE IF NOT EXISTS grants (id TEXT PRIMARY KEY, client TEXT NOT NULL,
      access TEXT NOT NULL UNIQUE, access_expires INTEGER NOT NULL, access_sealed BLOB NOT NULL,
      refresh TEXT NOT NULL UNIQUE, refresh_expires INTEGER NOT NULL, refresh_sealed BLOB NOT NULL, previous TEXT, rotated INTEGER, retry BLOB) STRICT;
    CREATE INDEX IF NOT EXISTS grants_previous ON grants(previous);`);
  // Grants made before the retry columns existed; they are disposable but must still load.
  if(!(db.prepare('PRAGMA table_info(grants)').all() as any[]).some(c=>c.name==='retry'))db.exec('ALTER TABLE grants ADD COLUMN rotated INTEGER; ALTER TABLE grants ADD COLUMN retry BLOB;');
  if(!db.prepare("SELECT 1 FROM meta WHERE key='secret'").get())db.prepare("INSERT INTO meta VALUES ('secret',?)").run(randomBytes(32));
  const key=db.prepare("SELECT value FROM meta WHERE key='secret'").get()!.value as Uint8Array;
  const sign=(text:string)=>createHmac('sha256',key).update(text).digest('base64url');
  const verify=(text:string,mac:string)=>{const a=Buffer.from(sign(text)),b=Buffer.from(mac);return a.length===b.length&&timingSafeEqual(a,b);};
  // AES-256-GCM under a key derived from the OAuth secret the client holds.
  const seal=(plain:string,under:string)=>{
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(hkdfSync('sha256',under,'memoir-oauth','seal',32)),iv);
    return Buffer.concat([iv,cipher.update(plain,'utf8'),cipher.final(),cipher.getAuthTag()]);
  };
  const open=(sealed:Uint8Array,under:string)=>{
    const b=Buffer.from(sealed),decipher=createDecipheriv('aes-256-gcm',Buffer.from(hkdfSync('sha256',under,'memoir-oauth','seal',32)),b.subarray(0,12));
    decipher.setAuthTag(b.subarray(-16));return Buffer.concat([decipher.update(b.subarray(12,-16)),decipher.final()]).toString('utf8');
  };
  const pasteFailure=createAuthFailures(),grantFailure=createAuthFailures();
  const challenge=`Bearer realm="memoir", resource_metadata="${issuer}/.well-known/oauth-protected-resource${mcpPath}"`;
  const client=(id:unknown):{name:string;redirects:string[]}|undefined=>{
    if(typeof id!=='string'||!id.startsWith(prefixes.client)||id.length>2048)return;
    const [body,mac]=id.slice(prefixes.client.length).split('.');
    if(!body||!mac||!verify(body,mac))return;
    try{const c=JSON.parse(Buffer.from(body,'base64url').toString('utf8'));return {name:c.n,redirects:c.r};}catch{return;}
  };
  const resourceOk=(value:unknown)=>value===undefined||value===''||[resource,issuer,issuer+'/'].includes(value as string);
  function prune(){
    const t=now();db.prepare('DELETE FROM codes WHERE expires<?').run(t-keptCodeMs);db.prepare('DELETE FROM grants WHERE refresh_expires<?').run(t);
  }
  const granted=(access:string,refresh:string,expires:number)=>({access_token:access,token_type:'Bearer',expires_in:Math.max(1,Math.round((expires-now())/1000)),refresh_token:refresh,scope:'memoir'});
  /** A rotation keeps the new pair sealed under the refresh token it replaced,
   * so a retry of the same refresh within a minute gets the same answer. */
  function issue(grantId:string,clientId:string,connectionToken:string,previous:string|null){
    const access=secret(prefixes.access),refresh=secret(prefixes.refresh),t=now();
    db.prepare(`INSERT INTO grants VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET access=excluded.access,access_expires=excluded.access_expires,
      access_sealed=excluded.access_sealed,refresh=excluded.refresh,refresh_expires=excluded.refresh_expires,refresh_sealed=excluded.refresh_sealed,previous=excluded.previous,
      rotated=excluded.rotated,retry=excluded.retry`)
      .run(grantId,clientId,digest(access),t+accessMs,seal(connectionToken,access),digest(refresh),t+refreshMs,seal(connectionToken,refresh),
        previous&&digest(previous),previous&&t,previous&&seal(JSON.stringify([access,refresh]),previous));
    return granted(access,refresh,t+accessMs);
  }
  const revokeGrant=(id:unknown)=>{if(typeof id==='string')db.prepare('DELETE FROM grants WHERE id=?').run(id);};

  const send=(res:ServerResponse,status:number,body:unknown,headers:Record<string,string>={})=>{
    res.writeHead(status,{'content-type':'application/json','cache-control':'no-store',pragma:'no-cache','x-content-type-options':'nosniff',...headers});
    res.end(JSON.stringify(body));
  };
  const page=(res:ServerResponse,status:number,body:string,formTarget?:string)=>{
    res.writeHead(status,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY',
      'referrer-policy':'same-origin',
      'content-security-policy':`default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'${formTarget?' '+formTarget:''}`});
    res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect Memoir</title>
<style>:root{color-scheme:light dark;--fg:#1d1d1f;--bg:#fafaf7;--muted:#5f5f63;--line:#d6d6d1;--accent:#2c5d4f}
@media (prefers-color-scheme:dark){:root{--fg:#ececea;--bg:#18191a;--muted:#a3a3a0;--line:#3a3b3c;--accent:#7cc0a9}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif}main{max-width:32rem;margin:3rem auto;padding:0 16px}
h1{font-size:1.4rem}p{margin:.8rem 0}.muted{color:var(--muted);font-size:.92rem}.warn{border-left:3px solid #c77d2c;padding-left:.7rem}
input[type=password]{box-sizing:border-box;width:100%;padding:.6rem;font:inherit;border:1px solid var(--line);border-radius:6px;background:transparent;color:inherit}
button{margin-top:1rem;padding:.6rem 1.2rem;font:inherit;border:0;border-radius:6px;background:var(--accent);color:var(--bg);cursor:pointer}
a{color:var(--accent)}.error{color:#c0392b}</style></head><body><main>${body}</main></body></html>`);
  };
  async function body(req:IncomingMessage){
    const chunks:Buffer[]=[];let bytes=0;
    for await(const chunk of req){bytes+=chunk.length;if(bytes>maxBody)throw Error('too_large');chunks.push(chunk);}
    return Buffer.concat(chunks).toString('utf8');
  }
  const form=async(req:IncomingMessage)=>{
    if((req.headers['content-type']??'').split(';')[0].trim().toLowerCase()!=='application/x-www-form-urlencoded')throw Error('content_type');
    return Object.fromEntries(new URLSearchParams(await body(req))) as Record<string,string>;
  };
  // The authorization request, checked the same way on the page and on its submission.
  const authorizeFields=['response_type','client_id','redirect_uri','code_challenge','code_challenge_method','state','scope','resource'];
  function checkAuthorize(q:Record<string,string|undefined>):{fatal:string}|{client:{name:string;redirects:string[]};redirect:string;error?:string}{
    const c=client(q.client_id);
    if(!c||typeof q.redirect_uri!=='string'||!allowedRedirect(q.redirect_uri)||!c.redirects.some(r=>sameRedirect(r,q.redirect_uri!)))
      return {fatal:'This connection request is not valid: its client or return address is not registered with Memoir. Start the connection again from your AI host.'};
    const fail=(error:string)=>({client:c,redirect:q.redirect_uri!,error});
    if(Object.values(q).some(v=>v!==undefined&&v.length>2048))return fail('invalid_request');
    if(q.response_type!=='code')return fail('unsupported_response_type');
    if(q.code_challenge_method!=='S256'||!/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge??''))return fail('invalid_request');
    if(!resourceOk(q.resource))return fail('invalid_target');
    return {client:c,redirect:q.redirect_uri!};
  }
  const back=(redirect:string,values:Record<string,string|undefined>)=>{
    const url=new URL(redirect);
    for(const [k,v] of Object.entries({...values,iss:issuer}))if(v!==undefined)url.searchParams.set(k,v);
    return url.href;
  };
  const redirectTo=(res:ServerResponse,location:string)=>{res.writeHead(302,{location,'cache-control':'no-store','referrer-policy':'no-referrer'});res.end();};
  function authorizePage(res:ServerResponse,q:Record<string,string|undefined>,c:{name:string},redirect:string,status=200,error=''){
    const fields=Object.fromEntries(authorizeFields.filter(k=>q[k]!==undefined).map(k=>[k,q[k]!]));
    const expires=String(now()+formMs),payload=JSON.stringify([fields,expires]);
    const hidden=Object.entries({...fields,expires,form:sign(payload)}).map(([k,v])=>`<input type="hidden" name="${escape(k)}" value="${escape(v)}">`).join('');
    const target=new URL(redirect),local=loopback(redirect);
    page(res,status,`<h1>Connect Memoir</h1>
<p>An AI host asks to use your Memoir. It calls itself <strong>${escape(String(c.name||'unnamed'))}</strong>. After you connect, you return to <strong>${escape(target.host)}</strong>.</p>
<p class="warn">${local?'This returns to a program on this computer. ':''}Continue only if you started this connection yourself, a moment ago, from your AI host. Anyone can make a link to this page and choose the name it shows. If this link reached you any other way, close the page: pasting your token here would give its sender your access to Memoir.</p>
<form method="post" action="/oauth/authorize">${hidden}
<p><label for="token">Paste your Memoir connection token</label></p>
<input id="token" name="token" type="password" autocomplete="off" spellcheck="false" required>
${error?`<p class="error" role="alert">${escape(error)}</p>`:''}
<button type="submit">Connect</button></form>
<p class="muted">The connection reaches exactly the memoirs this token reaches. Memoir stores the token only encrypted under the connection's own keys. Revoking the connection token ends its access too.</p>
<p class="muted"><a href="${escape(back(redirect,{error:'access_denied',state:q.state}))}">Cancel</a></p>`,target.origin);
  }

  async function authorize(req:IncomingMessage,res:ServerResponse,url:URL){
    if(req.method==='GET'){
      const q=Object.fromEntries(authorizeFields.map(k=>[k,url.searchParams.get(k)??undefined]));
      const checked=checkAuthorize(q);
      if('fatal' in checked){page(res,400,`<h1>Cannot connect</h1><p>${escape(checked.fatal)}</p>`);return;}
      if(checked.error){redirectTo(res,back(checked.redirect,{error:checked.error,state:q.state}));return;}
      authorizePage(res,q,checked.client,checked.redirect);return;
    }
    if(req.method!=='POST'){res.writeHead(405,{allow:'GET, POST'});res.end();return;}
    // A form posted from any other site is refused (with the form token, CSRF protection).
    if(req.headers.origin!==undefined&&req.headers.origin!==origin){page(res,403,'<h1>Cannot connect</h1><p>This form must be sent from the Memoir page itself.</p>');return;}
    let f:Record<string,string>;
    try{f=await form(req);}catch{page(res,400,'<h1>Cannot connect</h1><p>The form could not be read. Start the connection again from your AI host.</p>');return;}
    const q=Object.fromEntries(authorizeFields.map(k=>[k,f[k]]));
    const fields=Object.fromEntries(authorizeFields.filter(k=>q[k]!==undefined).map(k=>[k,q[k]!]));
    const checked=checkAuthorize(q);
    if(typeof f.form!=='string'||typeof f.expires!=='string'||!verify(JSON.stringify([fields,f.expires]),f.form)||!(Number(f.expires)>now())||'fatal' in checked||checked.error){
      page(res,400,'<h1>Cannot connect</h1><p>This page has expired or was changed. Start the connection again from your AI host.</p>');return;
    }
    const token=typeof f.token==='string'?f.token.trim():'';
    if(!token||!accepts(token)){
      const failure=pasteFailure(authPeer(req));
      if(failure.retryAfter){page(res,429,'<h1>Too many attempts</h1><p>Wait a minute, then start the connection again from your AI host.</p>');return;}
      authorizePage(res,q,checked.client,checked.redirect,401,'Memoir did not accept this token. Check that you copied the whole connection token.');return;
    }
    prune();
    const code=secret(prefixes.code);
    db.prepare('INSERT INTO codes VALUES (?,?,?,?,?,?,NULL)').run(digest(code),q.client_id!,q.redirect_uri!,q.code_challenge!,seal(token,code),now()+codeMs);
    redirectTo(res,back(checked.redirect,{code,state:q.state}));
  }

  const tokenError=(res:ServerResponse,error:string,description:string,status=400)=>send(res,status,{error,error_description:description});
  async function token(req:IncomingMessage,res:ServerResponse){
    if(req.method!=='POST'){res.writeHead(405,{allow:'POST'});res.end();return;}
    let f:Record<string,string>;
    try{f=await form(req);}catch{tokenError(res,'invalid_request','Send application/x-www-form-urlencoded.');return;}
    // Public clients name themselves; accept the HTTP Basic form some clients use.
    const basic=/^Basic\s+(.+)$/i.exec(req.headers.authorization??'')?.[1];
    let clientId:string|undefined=f.client_id;
    try{clientId??=basic?decodeURIComponent(Buffer.from(basic,'base64').toString('utf8').split(':')[0]):undefined;}catch{}
    if(!client(clientId))return tokenError(res,'invalid_client','Unknown client.',401);
    if(!resourceOk(f.resource))return tokenError(res,'invalid_target','This server issues tokens only for its Memoir endpoint.');
    const refused=(description:string)=>{
      const failure=grantFailure(authPeer(req));
      if(failure.retryAfter)return send(res,429,{error:'slow_down',error_description:'Too many failed grants.'},{'retry-after':String(failure.retryAfter)});
      tokenError(res,'invalid_grant',description);
    };
    prune();
    if(f.grant_type==='authorization_code'){
      const row=typeof f.code==='string'&&f.code.startsWith(prefixes.code)?db.prepare('SELECT * FROM codes WHERE hash=?').get(digest(f.code)) as any:undefined;
      if(!row)return refused('Unknown or expired authorization code.');
      // A replayed code ends whatever it already granted (OAuth 2.1 §4.1.3).
      if(row.grant_id!==null){revokeGrant(row.grant_id);return refused('This authorization code was already used.');}
      const verifier=f.code_verifier??'';
      const challenge=createHash('sha256').update(verifier).digest('base64url');
      if(row.expires<=now()||row.client!==clientId||!sameRedirect(row.redirect,f.redirect_uri??'')||!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)||challenge!==row.challenge){
        db.prepare('DELETE FROM codes WHERE hash=?').run(row.hash);return refused('The authorization code does not match this request.');
      }
      const connectionToken=open(row.sealed,f.code),grantId=randomBytes(16).toString('hex');
      db.prepare('UPDATE codes SET grant_id=? WHERE hash=?').run(grantId,row.hash);
      if(!accepts(connectionToken))return refused('The Memoir token behind this code is no longer accepted.');
      return send(res,200,issue(grantId,clientId!,connectionToken,null));
    }
    if(f.grant_type==='refresh_token'){
      const presented=typeof f.refresh_token==='string'&&f.refresh_token.startsWith(prefixes.refresh)?digest(f.refresh_token):'';
      const row=presented?db.prepare('SELECT * FROM grants WHERE refresh=?').get(presented) as any:undefined;
      if(!row){
        const stale=presented?db.prepare('SELECT * FROM grants WHERE previous=?').get(presented) as any:undefined;
        // A host retrying a refresh whose answer it lost, or racing itself, gets that same answer.
        if(stale&&stale.client===clientId&&stale.retry&&now()-stale.rotated<retryMs){
          const [access,refresh]=JSON.parse(open(stale.retry,f.refresh_token)) as string[];
          if(!accepts(open(stale.refresh_sealed,refresh))){revokeGrant(stale.id);return refused('The Memoir token behind this connection is no longer accepted.');}
          return send(res,200,granted(access,refresh,stale.access_expires));
        }
        // Later, a rotated-out refresh token presented again ends the grant: one of its holders is not the client.
        if(stale)revokeGrant(stale.id);
        return refused('Unknown, rotated or expired refresh token.');
      }
      if(row.client!==clientId)return refused('This refresh token belongs to another client.');
      const connectionToken=open(row.refresh_sealed,f.refresh_token);
      if(!accepts(connectionToken)){revokeGrant(row.id);return refused('The Memoir token behind this connection is no longer accepted.');}
      return send(res,200,issue(row.id,clientId!,connectionToken,f.refresh_token));
    }
    tokenError(res,'unsupported_grant_type','Use authorization_code or refresh_token.');
  }

  async function register(req:IncomingMessage,res:ServerResponse){
    if(req.method!=='POST'){res.writeHead(405,{allow:'POST'});res.end();return;}
    let m:any;
    try{
      if((req.headers['content-type']??'').split(';')[0].trim().toLowerCase()!=='application/json')throw Error();
      m=JSON.parse(await body(req));
    }catch{return send(res,400,{error:'invalid_client_metadata',error_description:'Send client metadata as JSON.'});}
    const redirects=m?.redirect_uris;
    if(!Array.isArray(redirects)||!redirects.length||redirects.length>8||!redirects.every((r:unknown)=>typeof r==='string'&&r.length<=512&&allowedRedirect(r)))
      return send(res,400,{error:'invalid_redirect_uri',error_description:'Memoir accepts the ChatGPT and Claude connector callbacks and loopback addresses.'});
    const name=typeof m.client_name==='string'?m.client_name.slice(0,100):'';
    const payload=Buffer.from(JSON.stringify({n:name,r:redirects})).toString('base64url'),clientId=`${prefixes.client}${payload}.${sign(payload)}`;
    // It must fit the authorization request's parameter limit.
    if(clientId.length>2048)return send(res,400,{error:'invalid_client_metadata',error_description:'Register fewer or shorter redirect URIs.'});
    send(res,201,{client_id:clientId,client_id_issued_at:Math.floor(now()/1000),client_name:name,redirect_uris:redirects,
      token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code']});
  }

  async function revoke(req:IncomingMessage,res:ServerResponse){
    if(req.method!=='POST'){res.writeHead(405,{allow:'POST'});res.end();return;}
    let f:Record<string,string>;
    try{f=await form(req);}catch{return tokenError(res,'invalid_request','Send application/x-www-form-urlencoded.');}
    if(typeof f.token==='string'&&f.token)db.prepare('DELETE FROM grants WHERE access=? OR refresh=?').run(digest(f.token),digest(f.token));
    res.writeHead(200,{'cache-control':'no-store'});res.end();
  }

  const resourceMetadata={resource,authorization_servers:[issuer],scopes_supported:['memoir'],bearer_methods_supported:['header'],resource_name:'Memoir'};
  const serverMetadata={issuer,authorization_endpoint:`${issuer}/oauth/authorize`,token_endpoint:`${issuer}/oauth/token`,
    registration_endpoint:`${issuer}/oauth/register`,revocation_endpoint:`${issuer}/oauth/revoke`,
    response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],code_challenge_methods_supported:['S256'],
    token_endpoint_auth_methods_supported:['none'],revocation_endpoint_auth_methods_supported:['none'],scopes_supported:['memoir'],
    authorization_response_iss_parameter_supported:true};
  return {
    challenge,
    async handle(req,res){
      const url=new URL(req.url??'/','http://memoir.invalid'),path=url.pathname;
      const metadata=path==='/.well-known/oauth-protected-resource'||path===`/.well-known/oauth-protected-resource${mcpPath}`?resourceMetadata
        :path==='/.well-known/oauth-authorization-server'?serverMetadata:undefined;
      if(metadata){
        if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{allow:'GET'});res.end();}
        else send(res,200,metadata,{'cache-control':'max-age=300'});
        return true;
      }
      const route={'/oauth/authorize':()=>authorize(req,res,url),'/oauth/token':()=>token(req,res),'/oauth/register':()=>register(req,res),'/oauth/revoke':()=>revoke(req,res)}[path];
      if(!route)return false;
      await route();return true;
    },
    connectionToken(bearer){
      if(!bearer.startsWith(prefixes.access))return undefined;
      const row=db.prepare('SELECT access_sealed,access_expires FROM grants WHERE access=?').get(digest(bearer)) as any;
      return row&&row.access_expires>now()?open(row.access_sealed,bearer):undefined;
    },
    close(){db.close();},
  };
}
