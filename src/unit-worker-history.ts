/** Closed, direct signed worker reads can travel as immutable database history.
 * Their private holders stay with the generation that created them. */
import type {DatabaseSync} from 'node:sqlite';
import {lstatSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {decodeJwt,decodeProtectedHeader} from 'jose';
import {storedRow} from './content.ts';
import {digest,fail} from './store.ts';
import {readPrivateConfiguration,validateSigningKey} from './private-configuration.ts';
import {privateDirectory} from './private-files.ts';
import {lifecycleFields} from './unit-lifecycle-contract.ts';
import {delegatedLifetime} from './delegated-read-auth.ts';
import {commandEndpoint} from './command-http.ts';
import type {UnitDescriptor} from './unit-descriptor.ts';

const kinds=['worker-remote','worker-reading-route','worker-read-authority'];
export const isWorkerHolderRecord=(kind:string)=>kinds.includes(kind);
const unsupported=()=>fail('handover_runtime_unsupported');
const hex=/^[0-9a-f]{64}$/;
interface ClosedHolder {
  holderKey:string; thumbprint:string; session:string; context:string; role:string;
  issuer:string; target:string; grant:string; records:string;
}
export function inspectClosedWorkerReads(db:DatabaseSync,unit:UnitDescriptor) {
  const select=db.prepare('SELECT * FROM records WHERE id=?');
  function row(id:string,kind:string) {
    const raw=select.get(id);
    if(!raw||raw.kind!==kind)unsupported();
    return storedRow(db,raw!);
  }
  const readers=db.prepare("SELECT * FROM records WHERE kind='worker-remote' ORDER BY id");
  const history=new Map<string,ClosedHolder>(),covered=new Set<string>();
  const routes=new Map<string,ReturnType<typeof row>>();
  for(const raw of db.prepare("SELECT * FROM records WHERE kind='worker-reading-route'").iterate()){
    const route=storedRow(db,raw);
    if(routes.has(route.data.holderKey))unsupported();
    routes.set(route.data.holderKey,route);
  }
  for(const raw of readers.iterate()){
    const reader=storedRow(db,raw),session=row(reader.actor,'session'),task=row(reader.parent,'task');
    if(reader.memoir!==unit.memoir||session.memoir!==reader.memoir||task.memoir!==reader.memoir||
      session.state!=='ended'||session.data.memoir!==unit.memoir||session.parent!==task.id||session.data.task!==task.id||
      session.actor!==task.actor||task.data.owner!==session.actor||session.data.account!==session.actor||session.data.role!==task.data.role||
      !['report','editor','reviewer'].includes(session.data.role)||!['finished','failed','stopped'].includes(task.state)||
      task.data.activeSession||task.data.reserved)unsupported();
    const usage=db.prepare("SELECT * FROM records WHERE kind='usage' AND parent=?");
    for(const rawUsage of usage.iterate(task.id)){
      const u=storedRow(db,rawUsage);
      if(u.state!=='known'||u.actor!==task.actor||u.memoir!==unit.memoir||u.data.task!==task.id||
        !Number.isFinite(u.data.amount))unsupported();
    }
    const route=routes.get(reader.id);
    if(!route||route.id!==session.id+':reading-route:'+digest(JSON.stringify([reader.id,route.data.name])))unsupported();
    const authority=row(reader.id+':authority:root','worker-read-authority');
    for(const record of [reader,route,authority]){
      if(record.memoir!==unit.memoir||record.actor!==session.id||record.parent!==task.id||record.state!=='active')unsupported();
      covered.add(record.id);
    }
    const d=route.data,root=d.root,hop=d.path?.[0];
    if(!lifecycleFields(reader.data,['context','holder'])||!lifecycleFields(authority.data,['context','holder'])||
      authority.data.context!==reader.data.context||authority.data.holder!==reader.data.holder||
      typeof reader.data.context!=='string'||!reader.data.context||!/^[A-Za-z0-9_-]{43}$/.test(reader.data.holder)||
      !lifecycleFields(d,['root','path','fingerprint','name','target','key','holderKey'])||!hex.test(d.fingerprint)||
      !lifecycleFields(root,['from','name','target','grant','endpoint'])||!Array.isArray(d.path)||d.path.length!==1||
      !lifecycleFields(hop,['issuer','name','target','grant','endpoint'])||
      root.from!==unit.memoir||hop.issuer!==root.from||root.target!==hop.target||d.target!==root.target||
      root.name!==hop.name||d.name!==root.name||root.endpoint!==hop.endpoint||root.grant!==hop.grant||
      ![root.name,root.grant,root.target].every(v=>typeof v==='string'&&v.length>0)||
      d.holderKey!==reader.id||d.key!==reader.id)unsupported();
    commandEndpoint(root.endpoint);
    const identity=digest(JSON.stringify([root.from,root.name,root.target,null,{grant:root.grant,issuer:d.fingerprint}]));
    if(reader.id!=='worker-remote:'+session.id+':'+identity)unsupported();
    const name=digest(reader.id)+'.json';
    history.set(name,{holderKey:reader.id,thumbprint:reader.data.holder,session:session.id,context:reader.data.context,
      role:session.data.role,issuer:hop.issuer,target:hop.target,grant:hop.grant,
      records:digest(JSON.stringify([reader,route,authority,session,task]))});
  }
  const count=db.prepare("SELECT COUNT(*) AS n FROM records WHERE kind IN ('worker-remote','worker-reading-route','worker-read-authority')").get();
  if(covered.size!==count?.n)unsupported();
  return history;
}
function expiredHolder(path:string,h:ClosedHolder) {
  const file=readPrivateConfiguration(path);
  if(!lifecycleFields(file,['key','thumbprint','authorization']))unsupported();
  const key=validateSigningKey(file.key,true);
  const thumbprint=Buffer.from(digest(JSON.stringify({crv:key.crv,kty:key.kty,x:key.x,y:key.y})),'hex').toString('base64url');
  const a=file.authorization;
  if(file.thumbprint!==thumbprint||thumbprint!==h.thumbprint||
    !lifecycleFields(a,['token','context','role','target','expiresAt'])||a.context!==h.context||
    a.role!==h.role||a.target!==h.target||typeof a.token!=='string'||a.token.length>8192||
    !Number.isSafeInteger(a.expiresAt)||a.expiresAt>Math.floor(Date.now()/1000))unsupported();
  // Inspect the expiration of the actual bearer credential as well as its cache.
  // No token or holder is trusted to authenticate a new request here.
  let jwt,header;
  try{jwt=decodeJwt(a.token);header=decodeProtectedHeader(a.token);}catch{return unsupported();}
  if(header.alg!=='ES256'||header.typ!=='memoir-read+jwt'||jwt.exp!==a.expiresAt||
    jwt.iss!==h.issuer||jwt.aud!==h.target||jwt.role!==h.role||jwt.ctx!==h.context||jwt.grant!==h.grant||
    (jwt.cnf as {jkt?:string})?.jkt!==thumbprint||typeof jwt.iat!=='number'||!Number.isSafeInteger(jwt.iat)||
    jwt.nbf!==jwt.iat||typeof jwt.root_iat!=='number'||!Number.isSafeInteger(jwt.root_iat)||jwt.root_iat>jwt.iat||
    a.expiresAt<=jwt.iat||a.expiresAt>jwt.root_iat+delegatedLifetime)unsupported();
}
export function checkWorkerHolderCustody(directory:string,current:Map<string,ClosedHolder>,prior:Map<string,ClosedHolder>) {
  const dir=join(directory,'worker-read-holders'),available=new Set<string>();
  if(lstatSync(dir,{throwIfNoEntry:false})){
    privateDirectory(dir);
    if(lstatSync(dir).uid!==process.getuid?.())unsupported();
    for(const name of readdirSync(dir))available.add(name);
  }
  for(const [name,old] of prior)if(current.get(name)?.records!==old.records)unsupported();
  for(const [name,h] of current){
    if(prior.has(name))continue;
    const path=join(dir,name);
    if(!available.delete(name)||lstatSync(path).uid!==process.getuid?.())unsupported();
    expiredHolder(path,h);
  }
  if(available.size)unsupported();
}
