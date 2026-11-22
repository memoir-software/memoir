/** One recoverable credential operation, independent of installation layout. */
import type {DatabaseSync} from 'node:sqlite';
import {existsSync,readdirSync,unlinkSync} from 'node:fs';
import {join,basename} from 'node:path';
import type {Engine} from './engine/core.ts';
import {Store,digest,fail} from './store.ts';
import {resolveJson} from './content.ts';
import {privateDirectory,privateFile,syncDirectory} from './private-files.ts';
import {readPrivateConfiguration} from './private-configuration.ts';
import {commandEndpoint,commandsPath} from './command-url.ts';
import {deliveryBytes as bytes,sameDelivery as same,deliveryKey as safeKey,deliveryText as text,deliveryDirectory as ensureDirectory,publishDelivery as publish,privateDeliveryFiles,checkDeliveryFiles,deliveryJson,type DeliveryFiles} from './local-delivery.ts';

export type AccessRequest=
  {operation:'grant';memoir:string;name:string;scope:string[]|null;endpoint:string;connection:string}|
  {operation:'replace';credential:string;scope:string[]|null;endpoint:string;connection:string}|
  {operation:'revoke';credential:string};
interface State {memoir:string;account:string|null;permission:'ordinary'|'owner';secrets:{hash:string;scope:string[]|null}[];}
interface Bound {request:AccessRequest;before:string;placement?:string;}
interface Result {operation:AccessRequest['operation'];memoir:string;account:string;permission:'ordinary'|'owner';revoked:number;}
interface Connection {name:string;endpoint:string;token:string;identity:string;startup:true;}
interface Witness {account:string;credential:string|null;event:{seq:number;digest:string}|null;}
interface Prepared {format:'memoir-access-1'|'memoir-access-2';bound:Bound;result:Result;connection:Connection|null;witness?:Witness;}
export interface AccessReceipt extends Result {requestHash:string;preparedHash:string;connectionHash:string|null;}
export interface UnitAccessReceipt extends AccessReceipt {placement:string;credentialHash:string|null;priorCredentials:string[];}
type Receipt=AccessReceipt|UnitAccessReceipt;
export interface AccessHooks {at?:(stage:'request'|'staged'|'committed'|'connection'|'complete'|'cleaned')=>void;}
export const accessKey=(key:string)=>`local-access:${key}`;
const fileNames=['request.json','prepared.json','connection.json','complete.json'];
const hash=(v:any)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const fields=(v:any,keys:string[])=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join()===keys.sort().join();
export function validateAccessRequest(input:any):AccessRequest {
  const operation=input?.operation;
  const keys=operation==='grant'?['operation','memoir','name','scope','endpoint','connection']:operation==='replace'?['operation','credential','scope','endpoint','connection']:['operation','credential'];
  if(!input||typeof input!=='object'||Array.isArray(input)||!['grant','replace','revoke'].includes(operation)||Object.keys(input).sort().join()!==keys.sort().join())fail('access_request');
  if(operation==='grant'){
    if(typeof input.memoir!=='string'||!input.memoir||typeof input.name!=='string'||!input.name.trim()||input.name.length>200)fail('access_request');
  }else if(typeof input.credential!=='string'||!input.credential)fail('access_request');
  if(operation!=='revoke'){
    if(!safeKey(input.connection)||input.scope!==null&&(!Array.isArray(input.scope)||!input.scope.length||input.scope.length>32||input.scope.some((x:any)=>typeof x!=='string')||new Set(input.scope).size!==input.scope.length))fail('access_request');
    commandEndpoint(input.endpoint);if(!commandsPath(input.endpoint))fail('access_endpoint');
  }
  if(operation==='grant')return {operation,memoir:input.memoir,name:input.name,scope:input.scope,endpoint:input.endpoint,connection:input.connection};
  if(operation==='replace')return {operation,credential:input.credential,scope:input.scope,endpoint:input.endpoint,connection:input.connection};
  return {operation,credential:input.credential};
}
function state(store:Store,request:AccessRequest):State {
  const a=request.operation==='grant'?undefined:store.get(request.credential);
  // Internal role accounts share storage, not the participant credential model.
  // Reject them at the common preview/effect boundary, before staging a secret.
  if(request.operation!=='grant'&&(a?.kind!=='account'||a.state!=='active'||!/^a_[a-f0-9]+$/.test(a.id)||typeof a.data.owner!=='boolean'))fail('access_credential');
  const memoir=request.operation==='grant'?request.memoir:a!.memoir,m=store.get(memoir);
  if(m?.kind!=='memoir'||m.state!=='active'||m.data.kind!=='ordinary')fail('access_memoir');
  if(store.unit&&memoir!==store.unit.memoir)fail('access_memoir');
  if(request.operation!=='revoke'&&request.scope!==null){
    if(!request.scope.includes(memoir)||request.scope.some(id=>{const r=store.get(id);return r?.kind!=='memoir'||r.state!=='active';}))fail('connection_scope');
  }
  return {memoir,account:a?.id??null,permission:a?.data.owner?'owner':'ordinary',secrets:a?store.list('credential',{memoir,state:'active'}).filter(c=>c.data.account===a.id).map(c=>({hash:c.id,scope:c.data.memoirs??null})).sort((a,b)=>a.hash.localeCompare(b.hash)):[]};
}
export function validateAccessReceipt(v:any):v is AccessReceipt {
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join()===['operation','memoir','account','permission','revoked','requestHash','preparedHash','connectionHash'].sort().join()&&
    ['grant','replace','revoke'].includes(v.operation)&&/^m_[a-f0-9]+$/.test(v.memoir)&&/^a_[a-f0-9]+$/.test(v.account)&&['ordinary','owner'].includes(v.permission)&&
    Number.isSafeInteger(v.revoked)&&v.revoked>=0&&hash(v.requestHash)&&hash(v.preparedHash)&&(v.operation==='revoke'?v.connectionHash===null:hash(v.connectionHash));
}
export function validateUnitAccessReceipt(v:any):v is UnitAccessReceipt {
  if(!v||!hash(v.placement)||(v.operation==='revoke'?v.credentialHash!==null:!hash(v.credentialHash))||
    !Array.isArray(v.priorCredentials)||v.priorCredentials.some((x:unknown)=>!hash(x))||new Set(v.priorCredentials).size!==v.priorCredentials.length||v.priorCredentials.length!==v.revoked)return false;
  const {placement,credentialHash,priorCredentials,...base}=v;return validateAccessReceipt(base);
}
const effectInput=(request:AccessRequest,placement?:string)=>placement?['unit-access',digest(JSON.stringify(request)),placement]:['access',digest(JSON.stringify(request))];
function checkedReceipt(r:{input:string;output:any}|undefined,request:AccessRequest,placement?:string):Receipt|undefined {
  if(!r)return;
  if(placement){
    if(!validateUnitAccessReceipt(r.output))fail('access_receipt_mismatch');
    if(r.output.placement!==placement)fail('access_placement_changed','This operation belongs to its original delivery placement. Use its retained source evidence; it cannot run again here.');
  }else if(!validateAccessReceipt(r.output))fail('access_receipt_mismatch');
  if(r.input!==JSON.stringify(effectInput(request,placement))||r.output.operation!==request.operation||
    (request.operation==='grant'?r.output.memoir!==request.memoir:r.output.account!==request.credential))fail('access_receipt_mismatch');return r.output;
}
function receipt(store:Pick<Store,'receipt'>,key:string,request:AccessRequest,placement?:string){
  return checkedReceipt(store.receipt(placement?'unit-access':'admin',placement?key:accessKey(key)),request,placement);
}
function checkDirectory(directory:string){
  privateDirectory(directory);
  if(readdirSync(directory).some(n=>!fileNames.flatMap(n=>[n,n+'.new']).includes(n)))fail('access_unknown_file');
  for(const n of readdirSync(directory))privateFile(join(directory,n));
}
function boundRequest(path:string,placement?:string):Bound {return boundInput(readPrivateConfiguration(path),placement);}
function boundInput(b:any,placement?:string):Bound {
  if(!b||Object.keys(b).sort().join()!==(placement?'before,placement,request':'before,request')||!hash(b.before)||placement&&b.placement!==placement)fail('access_request');
  return {request:validateAccessRequest(b.request),before:b.before,...(placement?{placement}: {})};
}
function checkedOutput(directory:string,r:AccessReceipt){
  const connection=join(directory,'connection.json'),prepared=join(directory,'prepared.json');
  if(r.connectionHash===null){if(existsSync(connection))fail('access_file_changed');}
  else if(digest(text(connection))!==r.connectionHash)fail('access_file_changed');
  if(existsSync(prepared)&&digest(text(prepared))!==r.preparedHash)fail('access_file_changed');
}
/** Historical delivery stays removable even after later secret changes. */
export function completedAccess(directory:string,store:Store){
  return completedAccessFiles(basename(directory),privateDeliveryFiles(directory),store).receipt;
}
/** Same completion contract for a captured delivery; it has no live authority. */
export function completedAccessFiles(key:string,files:DeliveryFiles,store:Pick<Store,'receipt'>){
  return completedFiles(key,files,(key,request)=>receipt(store,key,request));
}
function completed(directory:string,read:(key:string,request:AccessRequest)=>Receipt|undefined,placement?:string){
  return completedFiles(basename(directory),privateDeliveryFiles(directory),read,placement).receipt;
}
function completedFiles(key:string,files:DeliveryFiles,read:(key:string,request:AccessRequest)=>Receipt|undefined,placement?:string){
  checkDeliveryFiles(files,'access');
  if(!safeKey(key)||!files.names.includes('complete.json'))fail('access_incomplete');
  const bound=boundInput(deliveryJson(files,'request.json'),placement),r=read(key,bound.request);
  if(!r||digest(bytes(bound))!==r.requestHash||!same(deliveryJson(files,'complete.json'),r))fail('access_file_changed');
  if(r.connectionHash===null){if(files.names.includes('connection.json'))fail('access_file_changed');}
  else if(digest(files.text('connection.json'))!==r.connectionHash)fail('access_file_changed');
  if(files.names.includes('prepared.json')&&digest(files.text('prepared.json'))!==r.preparedHash)fail('access_file_changed');
  if(files.names.some(n=>n.endsWith('.new')))fail('access_incomplete');
  return {receipt:r,request:bound.request,connection:r.connectionHash===null?null:deliveryJson(files,'connection.json')};
}

function clean(directory:string){
  for(const name of ['prepared.json',...fileNames.map(n=>n+'.new')]){const p=join(directory,name);if(existsSync(p)){privateFile(p);unlinkSync(p);}}
  syncDirectory(directory);
}
function credentialEvidence(store:Store,r:Receipt,request:AccessRequest,credentialHash?:string){
  const a=store.get(r.account);
  if(a?.kind!=='account'||a.memoir!==r.memoir||typeof a.data.owner!=='boolean')fail('access_credential_evidence');
  if('placement' in r&&(r.memoir!==store.unit?.memoir||a.state!=='active'||a.data.owner!==(r.permission==='owner')))fail('access_credential_evidence');
  const originalHash='credentialHash' in r?r.credentialHash:credentialHash;
  for(const key of [...('priorCredentials' in r?r.priorCredentials:[]),...(originalHash?[originalHash]:[])]){
    const c=store.get(key);
    if(c?.kind!=='credential'||c.memoir!==r.memoir||c.data.account!==r.account||!['active','revoked'].includes(c.state))fail('access_credential_evidence');
    if('priorCredentials' in r&&r.priorCredentials.includes(key)&&c.state!=='revoked')fail('access_credential_evidence');
    if('placement' in r&&key===originalHash&&request.operation!=='revoke'&&!same(c.data.memoirs??null,request.scope))fail('access_credential_evidence');
  }
  return a;
}
function currentAccess(store:Store,directory:string,r:Receipt,request:AccessRequest){
  const a=credentialEvidence(store,r,request);
  const active=store.list('credential',{memoir:r.memoir,state:'active'}).filter(c=>c.data.account===r.account);
  if('placement' in r&&active.length>1)fail('access_credential_evidence');
  if(r.operation==='revoke')return active.length?'superseded':'revoked';
  const token=readPrivateConfiguration(join(directory,'connection.json')).token;
  if(typeof token!=='string')fail('access_credential_evidence');
  credentialEvidence(store,r,request,digest(token));
  const original=store.get(digest(token));
  if(original?.kind!=='credential'||original.memoir!==r.memoir||original.data.account!==r.account||!['active','revoked'].includes(original.state)||
    'credentialHash' in r&&r.credentialHash!==original.id)fail('access_credential_evidence');
  if(a.state!=='active'||a.data.owner!==(r.permission==='owner'))return 'superseded';
  return active.length===1&&active[0].id===digest(token)?'active':'superseded';
}

function eventWitness(db:DatabaseSync,seq:number){
  const r=db.prepare('SELECT * FROM events WHERE seq=?').get(seq);if(!r)return;
  const {data,refs,...fields}=r;return digest(JSON.stringify({...fields,data:resolveJson(db,r)}));
}
function prepared(path:string,bound:Bound):Prepared {
  const p=readPrivateConfiguration(path) as Prepared;
  if(!p||!['memoir-access-1','memoir-access-2'].includes(p.format)||!fields(p,p.format==='memoir-access-1'?['format','bound','result','connection']:['format','bound','result','connection','witness'])||
    !same(p.bound,bound)||!fields(p.result,['operation','memoir','account','permission','revoked'])||p.result.operation!==bound.request.operation||
    !/^a_[a-f0-9]+$/.test(p.result.account)||!/^m_[a-f0-9]+$/.test(p.result.memoir)||!['ordinary','owner'].includes(p.result.permission)||
    !Number.isSafeInteger(p.result.revoked)||p.result.revoked<0||
    (bound.request.operation==='grant'?p.result.memoir!==bound.request.memoir:p.result.account!==bound.request.credential))fail('access_staging_evidence');
  if(bound.request.operation==='revoke'){if(p.connection!==null)fail('access_staging_evidence');}
  else if(!fields(p.connection,['name','endpoint','token','identity','startup'])||typeof p.connection!.token!=='string'||p.connection!.identity!==p.result.memoir||p.connection!.name!==bound.request.connection||
    p.connection!.endpoint!==bound.request.endpoint||p.connection!.startup!==true)fail('access_staging_evidence');
  if(p.format==='memoir-access-2'){
    const w=p.witness;
    if(!w||!fields(w,['account','credential','event'])||w.account!==p.result.account||w.credential!==(p.connection?digest(p.connection.token):null)||
      (p.result.operation==='revoke'? !w.event||!fields(w.event,['seq','digest'])||!Number.isSafeInteger(w.event.seq)||w.event.seq<1||!hash(w.event.digest):w.event!==null))fail('access_staging_evidence');
  }
  return p;
}
/** No receipt is not proof of rollback. A retained generated identity or exact
 * mutation event witnesses an earlier commit whose authority is now missing. */
function requireUncommitted(store:Store,path:string,bound:Bound){
  if(!existsSync(path))return;
  const p=prepared(path,bound);
  if(p.format!=='memoir-access-2'||!p.witness)fail('access_staging_evidence');
  const w=p.witness;
  if(p.result.operation==='grant'&&store.get(w.account)||w.credential&&store.get(w.credential)||
    w.event&&eventWitness(store.db,w.event.seq)===w.event.digest)fail('access_receipt_missing');
}

/** Caller owns only its selected installation. Placement is the exact admitted
 * source delivery identity; a carried receipt cannot replay on a successor. */
export function executeAccess(e:Engine,root:string,key:string,request:AccessRequest,hooks:AccessHooks={},options:{placement?:string;beforeFiles?:()=>void}={}){
  const placement=options.placement;
  // A converted legacy operation stays bound to its original private delivery.
  // The changed actor namespace must not turn its old key into a fresh effect.
  if(placement){
    const legacy=e.store.receipt('admin',accessKey(key));
    if(legacy){
      if(legacy.input!==JSON.stringify(effectInput(request)))fail('operation_key_reused');
      checkedReceipt(legacy,request);
      fail('access_placement_changed','This operation belongs to its original delivery placement. Use its retained source evidence; it cannot run again here.');
    }
  }
  let r=receipt(e.store,key,request,placement);
  if(r&&placement)credentialEvidence(e.store,r,request);
  const before=r?undefined:state(e.store,request);
  options.beforeFiles?.();
  const directory=join(root,'access',key);
  // Missing committed files never create a replacement delivery directory.
  if(r&&!existsSync(directory))fail('access_file_missing');
  ensureDirectory(join(root,'access'));ensureDirectory(directory);checkDirectory(directory);
  const requestPath=join(directory,'request.json'),preparedPath=join(directory,'prepared.json'),connectionPath=join(directory,'connection.json'),complete=join(directory,'complete.json');
  let bound:Bound;
  if(existsSync(requestPath)){
    bound=boundRequest(requestPath,placement);if(!same(bound.request,request))fail('operation_key_reused');
  }else{
    if(r||existsSync(preparedPath)||existsSync(connectionPath)||existsSync(complete))fail('access_file_missing');
    bound={request,before:digest(JSON.stringify(before)),...(placement?{placement}:{})};publish(requestPath,bound);
  }
  hooks.at?.('request');
  if(existsSync(complete)){
    if(!r||digest(bytes(bound))!==r.requestHash||!same(readPrivateConfiguration(complete),r))fail('access_file_changed');checkedOutput(directory,r);currentAccess(e.store,directory,r,request);clean(directory);
  }else{
    if(!r){
      if(existsSync(connectionPath))fail('access_uncommitted_output');
      requireUncommitted(e.store,preparedPath,bound);
      r=e.store.effect(placement?'unit-access':'admin',placement?key:accessKey(key),effectInput(request,placement),()=>{
        const prior=state(e.store,request);if(digest(JSON.stringify(prior))!==bound.before)fail('access_state_changed');
        let account:string,token:string|null=null,event:Witness['event']=null;
        if(request.operation==='grant'){const issued=e.createCredential(prior.memoir,request.name,'ordinary',request.scope??undefined);account=issued.credential;token=issued.token;}
        else if(request.operation==='replace'){const issued=e.replaceCredentialSecret(request.credential,request.scope);account=issued.credential;token=issued.token;}
        else{
          account=e.revokeCredential(request.credential).credential;
          const seq=Number(e.store.db.prepare("SELECT max(seq) seq FROM events WHERE subject=? AND type='credential_revoked'").get(account)!.seq);
          event={seq,digest:eventWitness(e.store.db,seq)!};
        }
        const result:Result={operation:request.operation,memoir:prior.memoir,account,permission:prior.permission,revoked:prior.secrets.length};
        const connection:Connection|null=request.operation==='revoke'?null:{name:request.connection,endpoint:request.endpoint,token:token!,identity:prior.memoir,startup:true};
        const plan:Prepared={format:'memoir-access-2',bound,result,connection,witness:{account,credential:token===null?null:digest(token),event}};
        publish(preparedPath,plan);hooks.at?.('staged');
        return {...result,requestHash:digest(bytes(bound)),preparedHash:digest(bytes(plan)),connectionHash:connection===null?null:digest(bytes(connection)),
          ...(placement?{placement,credentialHash:plan.witness!.credential,priorCredentials:prior.secrets.map(c=>c.hash)}:{})};
      });
    }
    hooks.at?.('committed');e.store.requireActiveUnit();
    const raw=text(preparedPath);if(digest(raw)!==r.preparedHash||digest(bytes(bound))!==r.requestHash)fail('access_file_changed');
    const plan=prepared(preparedPath,bound);
    credentialEvidence(e.store,r,request,plan.connection?digest(plan.connection.token):undefined);
    if(plan.connection===null){if(existsSync(connectionPath))fail('access_file_changed');}
    else if(existsSync(connectionPath)){if(digest(text(connectionPath))!==r.connectionHash)fail('access_file_changed');}
    else publish(connectionPath,plan.connection);
    hooks.at?.('connection');e.store.requireActiveUnit();publish(complete,r);hooks.at?.('complete');clean(directory);
  }
  hooks.at?.('cleaned');e.store.requireActiveUnit();
  const access=currentAccess(e.store,directory,r,request);
  return {state:'complete',operation:key,action:r.operation,memoir:r.memoir,credential:r.account,permission:r.permission,revoked:r.revoked,
    access,directory,connection:r.connectionHash===null||placement&&access!=='active'?null:connectionPath,
    activation:'Credential delivery only. Install the private entry in the intended Memoir MCP client configuration; no service or MCP client login was changed.'};
}

export function previewAccess(store:Store,request:AccessRequest){
  const before=state(store,request);return {applied:false,operation:request.operation,memoir:before.memoir,credential:before.account,permission:before.permission,
    activeSecretsRevoked:before.secrets.length,scope:request.operation==='revoke'?null:request.scope,connection:request.operation==='revoke'?null:request.connection};
}

/** Handover checks only this placement's deliveries. Older receipts remain
 * spent in the database, while their private output belongs to the old host. */
export function inspectAccessArtifacts(root:string,db:DatabaseSync,placement:string,memoir:string){
  const container=join(root,'access'),expected=new Set<string>();
  for(const raw of db.prepare("SELECT key,input,output,refs FROM receipts WHERE actor='unit-access'").iterate()){
    const r=resolveJson(db,raw,'output'),input=resolveJson(db,raw,'input');
    if(!validateUnitAccessReceipt(r)||r.memoir!==memoir||!safeKey(String(raw.key))||!Array.isArray(input)||input.length!==3||
      input[0]!=='unit-access'||!hash(input[1])||input[2]!==r.placement)fail('access_receipt_mismatch');
    if(r.placement===placement)expected.add(String(raw.key));
  }
  if(!existsSync(container)){if(expected.size)fail('access_file_missing');return;}
  privateDirectory(container);
  // Every entry must be a complete, known operation; no unknown subtree is
  // excluded merely because its top-level name resembles access output.
  for(const key of readdirSync(container)){
    const directory=join(container,key);
    const r=completed(directory,(key,request)=>{
      const raw=db.prepare("SELECT input,output,refs FROM receipts WHERE actor='unit-access' AND key=?").get(key);
      return checkedReceipt(raw?{input:JSON.stringify(resolveJson(db,raw,'input')),output:resolveJson(db,raw,'output')}:undefined,request,placement);
    },placement);
    if(!expected.delete(key)||!r)fail('access_receipt_mismatch');
  }
  if(expected.size)fail('access_file_missing');
}
