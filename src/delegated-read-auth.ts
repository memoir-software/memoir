import {publicSigningKey} from './private-configuration.ts';
export {publicSigningKey} from './private-configuration.ts';
import type {UnitLifecycleState} from './unit-lifecycle-contract.ts';
/** Private issuer configuration and source-local delegated reading authority.
 * Tokens and private keys are transport/configuration, never model results. */
import {randomUUID,createHash} from 'node:crypto';
import {SignJWT,jwtVerify,decodeProtectedHeader,decodeJwt,importJWK,calculateJwkThumbprint,type JWK} from 'jose';
import type {Engine,Role} from './engine/core.ts';
import {digest,fail,row,MemoirError} from './store.ts';
import {ordinaryReach,readingDiscovery,type ReadingDiscoveryRequest} from './delegated-discovery.ts';
export const delegatedLifetime=1800;
const roles:Role[]=['external','report','editor','reviewer'];
const text=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=256;
const integer=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>=0;
const hash=(s:string)=>createHash('sha256').update(s).digest('base64url');
const now=(e:Engine)=>Math.floor(Date.parse(e.now())/1000);
/** `aud` names the source memoir's identity, never an address: a pass stays
 * valid wherever that memoir answers, and nowhere else. */
export interface DelegatedClaims {iss:string;aud:string;grant:string;ctx:string;role:Role;cnf:{jkt:string};iat:number;nbf:number;exp:number;root_iat:number;}
export interface DelegatedPrincipal extends DelegatedClaims {source:string;kid:string;keyFingerprint:string;}
/** `endpoint` is where clients reach the target; it is not part of any pass. */
export interface DelegatedRoute {target:string;endpoint:string;grant:string;name?:string;placement?:UnitLifecycleState;}
export interface DelegatedRouteDescriptor {issuer:string;target:string;endpoint:string;grant:string;name:string;placement?:UnitLifecycleState;}
export interface DelegatedIssuer {memoir:string;kid:string;privateJwk:JWK;routes:DelegatedRoute[];}
/** `endpoint` is this server's one public address, a locator and never an
 * identity: possession (`htu`) and placement proofs must name it, so a request
 * relayed or sent to any other address refuses. Passes never contain it. */
export interface DelegatedConfiguration {endpoint:string;issuers:DelegatedIssuer[];}
export interface AuthorizationRequest {issuer:string;target:string;context:string;grant?:string;}
export interface DelegatedAuthorization {token:string;context:string;expiresAt:number;role:Role;target:string;}
function strictPublicKey(key:JWK){
  if(!key||Object.keys(key).some(k=>!['kty','crv','x','y'].includes(k)))fail('delegated_key');
  return publicSigningKey(key);
}
/** Authorized local administration only. A new grant always has a new identity. */
export function grantDelegatedReading(e:Engine,source:string,issuer:string,kid:string,key:JWK){
  if(e.memoir(source).data.kind!=='ordinary'||!text(issuer)||!text(kid))fail('delegated_configuration');
  const publicJwk=strictPublicKey(key),id=randomUUID();
  e.store.put(row('delegated-read-grant',id,source,{issuer,kid,publicJwk,keyFingerprint:digest(JSON.stringify(publicJwk))},'admin'));
  return id;
}
export function revokeDelegatedReading(e:Engine,id:string){const r=e.record(id,'delegated-read-grant');r.state='revoked';e.store.put(r);}
/** Synchronous admission check also used by engine sessions and retained replay. */
export function checkDelegatedPrincipal(e:Engine,p:DelegatedPrincipal){
  if(!Number.isFinite(now(e))||now(e)<p.nbf||now(e)<p.iat)fail('delegated_denied');
  if(now(e)>=p.exp)fail('delegated_expired','Reading authorization expired.');
  const g=e.store.get(p.grant);
  if(g?.kind!=='delegated-read-grant'||g.state!=='active'||g.memoir!==p.source||g.data.issuer!==p.iss||g.data.kid!==p.kid||g.data.keyFingerprint!==p.keyFingerprint||e.memoir(p.source).state!=='active'||e.memoir(p.source).data.kind!=='ordinary')fail('delegated_denied');
}
/** The audience must be the grant's own source memoir, an identity this
 * server hosts; the address the request arrived at is the proof's concern. */
export async function verifyDelegatedAuthorization(e:Engine,token:string):Promise<DelegatedPrincipal>{
  try{
    if(typeof token!=='string'||token.length>8192)fail('delegated_denied');
    const h=decodeProtectedHeader(token),untrusted=decodeJwt(token);
    if(h.alg!=='ES256'||h.typ!=='memoir-read+jwt'||!text(h.kid)||Object.keys(h).some(k=>!['alg','typ','kid'].includes(k))||!text(untrusted.grant))fail('delegated_denied');
    const g=e.store.get(untrusted.grant);
    if(g?.kind!=='delegated-read-grant'||g.state!=='active'||g.data.kid!==h.kid)fail('delegated_denied');
    const {payload}=await jwtVerify(token,await importJWK(g.data.publicJwk,'ES256'),{algorithms:['ES256'],typ:'memoir-read+jwt',issuer:g.data.issuer,audience:g.memoir,currentDate:new Date(e.now()),clockTolerance:0,requiredClaims:['iss','aud','iat','nbf','exp']});
    const p=payload as unknown as DelegatedClaims;
    if(Object.keys(p).some(k=>!['iss','aud','grant','ctx','role','cnf','iat','nbf','exp','root_iat'].includes(k))||
      ![p.iss,p.aud,p.grant,p.ctx].every(text)||p.aud!==g.memoir||!roles.includes(p.role)||
      !p.cnf||Object.keys(p.cnf).length!==1||!text(p.cnf.jkt)||![p.iat,p.nbf,p.exp,p.root_iat].every(integer)||
      p.root_iat>p.iat||p.iat>now(e)||p.nbf!==p.iat||p.exp<=p.iat||p.exp>p.root_iat+delegatedLifetime)fail('delegated_denied');
    const principal={...p,source:p.aud,kid:h.kid,keyFingerprint:g.data.keyFingerprint};checkDelegatedPrincipal(e,principal);return principal;
  }catch(error){
    if(error instanceof MemoirError)throw error;
    if((error as any)?.code==='ERR_JWT_EXPIRED')fail('delegated_expired','Reading authorization expired.');
    fail('delegated_denied');
  }
}
/** RFC9449 proof fields plus a Memoir-specific hash of the exact JSON request.
 * The extra request hash binds our application envelope; this is not OAuth. */
export async function verifyDelegatedProof(e:Engine,proof:string,token:string,endpoint:string,request:unknown,expectedKey?:string){
  try{
    if(typeof proof!=='string'||proof.length>8192)fail('delegated_proof');
    const header=decodeProtectedHeader(proof);
    if(header.alg!=='ES256'||header.typ!=='dpop+jwt'||Object.keys(header).some(k=>!['alg','typ','jwk'].includes(k)))fail('delegated_proof');
    const jwk=strictPublicKey(header.jwk!),jkt=await calculateJwkThumbprint(jwk,'sha256');
    if(expectedKey&&jkt!==expectedKey)fail('delegated_proof');
    const {payload:p}=await jwtVerify(proof,await importJWK(jwk,'ES256'),{algorithms:['ES256'],typ:'dpop+jwt'});
    if(Object.keys(p).some(k=>!['jti','iat','htm','htu','ath','request_hash'].includes(k))||!text(p.jti)||!integer(p.iat)||p.iat>now(e)||p.iat<now(e)-60||p.htm!=='POST'||p.htu!==endpoint||p.ath!==hash(token)||p.request_hash!==hash(JSON.stringify(request)))fail('delegated_proof');
    const key=`delegated-proof:${digest(`${jkt}\0${p.jti}`)}`;
    e.store.transaction(()=>{
      if(e.store.get(key))fail('delegated_proof_replay');
      // Existing (kind,parent,id) index bounds cleanup to 64 expired proofs.
      // Equality remains replay-protected: proofs exactly 60 seconds old pass.
      e.store.db.prepare("DELETE FROM records WHERE id IN (SELECT id FROM records WHERE kind='delegated-proof' AND parent<? ORDER BY parent,id LIMIT 64)").run(new Date(now(e)*1000).toISOString());
      e.store.put(row('delegated-proof',key,e.store.localScope,{},'host',new Date((p.iat!+60)*1000).toISOString()));
    });
    return jkt;
  }catch(error){if(error instanceof MemoirError)throw error;fail('delegated_proof');}
}
/** Host utility: private key never leaves the machine layer. Every retry uses a new proof. */
export async function signDelegatedProof(key:JWK,token:string,endpoint:string,request:unknown,at:number){
  return new SignJWT({htm:'POST',htu:endpoint,ath:hash(token),request_hash:hash(JSON.stringify(request))}).setProtectedHeader({alg:'ES256',typ:'dpop+jwt',jwk:publicSigningKey(key)}).setIssuedAt(at).setJti(randomUUID()).sign(await importJWK(key,'ES256'));
}
export function createDelegatedIssuer(e:Engine,config:DelegatedConfiguration){
  async function issue(r:AuthorizationRequest,jkt:string,authority:{binding:string;role:Role;root:number;expires:number},recheck:()=>void):Promise<DelegatedAuthorization>{
    if(!r||Object.keys(r).some(k=>!['issuer','target','context','grant'].includes(k))||![r.issuer,r.target,r.context].every(text)||r.grant!==undefined&&!text(r.grant))fail('invalid_arguments');
    const select=()=>{
      const issuers=config.issuers.filter(i=>i.memoir===r.issuer);
      if(issuers.length!==1)fail('delegated_denied');
      const issuer=issuers[0],routes=[...new Map(issuer.routes.filter(x=>x.target===r.target&&(r.grant===undefined||x.grant===r.grant)).map(x=>[JSON.stringify([x.target,x.grant,x.endpoint]),x])).values()];
      if(routes.length!==1||e.memoir(issuer.memoir).state!=='active'||e.memoir(issuer.memoir).data.kind!=='ordinary')fail('delegated_denied');
      return {issuer,route:routes[0]};
    };
    const {issuer,route}=structuredClone(select()),configuration=JSON.stringify({issuer,route});
    const current=()=>{recheck();if(JSON.stringify(select())!==configuration)fail('delegated_denied');};
    const at=now(e),expires=Math.min(at+delegatedLifetime,authority.root+delegatedLifetime,authority.expires),key=`delegated-binding:${digest(JSON.stringify([issuer.memoir,route.target,route.grant,authority.binding,r.context,jkt]))}`;
    current();if(expires<=at)fail('delegated_expired','Reading authorization expired.');
    let binding=e.store.get(key);
    if(!binding){binding=row('delegated-binding',key,issuer.memoir,{context:randomUUID()},'host');e.store.put(binding);}
    const claims:DelegatedClaims={iss:issuer.memoir,aud:route.target,grant:route.grant,ctx:binding.data.context,role:authority.role,cnf:{jkt},iat:at,nbf:at,exp:expires,root_iat:authority.root};
    const token=await new SignJWT({...claims}).setProtectedHeader({alg:'ES256',typ:'memoir-read+jwt',kid:issuer.kid}).sign(await importJWK(issuer.privateJwk,'ES256'));
    current();if(now(e)>=expires)fail('delegated_expired');return {token,context:claims.ctx,expiresAt:expires,role:claims.role,target:claims.aud};
  }
  function accountAuthority(token:string,context:string){
    const account=e.accountCredential(token);
    if(!e.contexts.knows(token,context))fail('context_unknown');
    const session=e.session(e.contexts.open(token,context).token),credential=e.store.get(digest(token))!;
    return {root:account.memoir,session,allowed:(m:string)=>credential.data.memoirs===undefined||credential.data.memoirs.includes(m)};
  }
  function workerAuthority(sessionToken:string,context:string){
    const s=e.session(sessionToken);
    if(!s.data.task||s.data.role==='external'||s.id!==context||e.memoir(s.memoir).state!=='active'||e.memoir(s.memoir).data.kind!=='ordinary')fail('delegated_denied');
    return s;
  }
  return {
    discoverAccount(token:string,r:ReadingDiscoveryRequest){
      const a=accountAuthority(token,r?.context);return readingDiscovery(e,a.root,r,config,a.allowed);
    },
    discoverInherited(parent:DelegatedPrincipal,r:ReadingDiscoveryRequest){
      checkDelegatedPrincipal(e,parent);if(r?.context!==parent.ctx)fail('delegated_context');
      return readingDiscovery(e,parent.source,r,config);
    },
    discoverWorker(sessionToken:string,r:ReadingDiscoveryRequest){
      const s=workerAuthority(sessionToken,r?.context);return readingDiscovery(e,s.memoir,r,config);
    },
    async account(token:string,r:AuthorizationRequest,jkt:string){
      r=structuredClone(r);
      const check=()=>{
        const a=accountAuthority(token,r?.context);
        if(!ordinaryReach(e,a.root,r.issuer)||!e.allowed(a.session,r.issuer)||!a.allowed(r.target))fail('delegated_denied');
      };check();
      return issue(r,jkt,{binding:digest(token),role:'external',root:now(e),expires:now(e)+delegatedLifetime},check);
    },
    async inherited(parent:DelegatedPrincipal,r:AuthorizationRequest,jkt:string){
      parent=structuredClone(parent);r=structuredClone(r);
      const check=()=>{checkDelegatedPrincipal(e,parent);if(!ordinaryReach(e,parent.source,r.issuer)||parent.ctx!==r.context||parent.cnf.jkt!==jkt)fail('delegated_denied');};check();
      return issue(r,jkt,{binding:JSON.stringify([parent.iss,parent.source,parent.grant,parent.ctx,parent.cnf.jkt,parent.role]),role:parent.role,root:parent.root_iat,expires:parent.exp},check);
    },
    /** Sealed local runner only; no external endpoint accepts worker session tokens. */
    async worker(sessionToken:string,r:AuthorizationRequest,jkt:string){
      r=structuredClone(r);const original=workerAuthority(sessionToken,r?.context),identity=JSON.stringify([original.memoir,original.data.task,original.data.role]);
      const check=()=>{const s=workerAuthority(sessionToken,r.context);if(JSON.stringify([s.memoir,s.data.task,s.data.role])!==identity||!ordinaryReach(e,s.memoir,r.issuer))fail('delegated_denied');};check();
      return issue(r,jkt,{binding:original.id,role:original.data.role,root:now(e),expires:now(e)+delegatedLifetime},check);
    }
  };
}
