/** Private P3 placement handover. No public administration or content deletion.
 * Administrative trust pins are explicit inputs, never inferred from discovery.
 * The canonical unit directory owns every artifact admitted by this increment.
 */
import {validateUnitMovement,lifecycleAddressEndpoint,signLifecycle,type SignedUnitMovement,type UnitPlacementTrust,type UnitSuccessor,type UnitActivationStatement,type SignedUnitActivation} from './unit-lifecycle-contract.ts';
export type {UnitPlacementTrust,UnitSuccessor,UnitActivationStatement,SignedUnitActivation} from './unit-lifecycle-contract.ts';
import {createPrivateKey,createPublicKey,randomBytes,randomUUID,sign,verify} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {existsSync,mkdirSync,readFileSync,renameSync,linkSync,unlinkSync} from 'node:fs';
import {dirname,join} from 'node:path';
import type {JWK} from 'jose';
import {validateSigningKey,readPrivateConfiguration} from './private-configuration.ts';
import {publicSigningKey} from './private-configuration.ts';
import {checkedPath,privateDirectory,privateFile,syncDirectory,writeNew} from './private-files.ts';
import {ownLocalInstance} from './local-ownership.ts';
import {digest,fail} from './store.ts';
import {fenceUnitSource} from './unit-fencing.ts';
import {requireUnitHostPlacement,reserveUnitHostPlacement,inspectUnitHostReservation,readUnitHostOperation,retainUnitHostOperation,activateUnitHostPlacement,unitHostDisposition} from './unit-placement.ts';
import {validateUnit,parseUnitPlacement,type UnitDescriptor} from './unit-descriptor.ts';
import {buildHandoverFiles,copyPrivate,inspectHandoverSnapshot,inventoryHandoverFiles,syncFile,fileDigest,type HandoverFile} from './unit-handover-files.ts';
export interface UnitHandoverReservation {mode?:'private-pull';memoir:string;operation:string;predecessor:UnitPlacementTrust;successor:UnitSuccessor;}
export interface UnitHandoverOffer extends UnitHandoverReservation {format:'memoir-handover-offer-1';}
export interface UnitHandoverStatement extends UnitHandoverReservation {
  format:'memoir-handover-1';unit:UnitDescriptor;files:HandoverFile[];commitment:string;
}
export interface SignedHandover<T=UnitHandoverOffer|UnitHandoverStatement> {document:T;signature:string;}
export interface UnitHandoverChallenge {phase:'reserved'|'staged';nonce:string;signed:SignedHandover;}
export interface UnitHandoverProof {format:'memoir-handover-proof-1';phase:'reserved'|'staged';nonce:string;endpoint:string;document:string;signature:string;}
export interface UnitHandoverPackage {directory:string;signed:SignedHandover<UnitHandoverStatement>;permission:{challenge:UnitHandoverChallenge;proof:UnitHandoverProof};movement:SignedUnitMovement|null;}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const fields=(v:any,keys:string[])=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join()===keys.sort().join();
const positive=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>0;
const memoirId=(v:unknown)=>typeof v==='string'&&/^m_[a-f0-9]{32}$/.test(v);
const operation=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=256&&v.trim()===v;
function trust(t:UnitPlacementTrust) {
  if(!fields(t,['memoir','generation','publicKey'])||!memoirId(t.memoir)||!positive(t.generation))fail('handover_inputs');
  validateSigningKey(t.publicKey);return {memoir:t.memoir,generation:t.generation,publicKey:publicSigningKey(t.publicKey)};
}
function reservation(input:UnitHandoverReservation):UnitHandoverReservation {
  const modeFields=input?.mode==='private-pull'?['mode']:[];
  if(!fields(input,[...modeFields,'memoir','operation','predecessor','successor'])||!memoirId(input.memoir)||!operation(input.operation)||
    !fields(input.successor,['generation','publicKey','endpoint','placement']))fail('handover_inputs');
  const predecessor=trust(input.predecessor),s=input.successor;validateSigningKey(s.publicKey);
  if(predecessor.memoir!==input.memoir||!positive(s.generation)||s.generation!==predecessor.generation+1||same(publicSigningKey(s.publicKey),predecessor.publicKey)||
    typeof s.endpoint!=='string'||s.endpoint.length>2048||typeof s.placement!=='string'||!(/^[a-f0-9]{64}$/.test(s.placement)))fail('handover_inputs');
  // Both forms name a command address. A private reservation uses the native loopback reader.
  if(!lifecycleAddressEndpoint(s.endpoint))fail('handover_inputs');
  if(input.mode==='private-pull'){
    const url=new URL(s.endpoint);
    if(url.href!==s.endpoint||url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||Number(url.port)<1||url.pathname!=='/v1/commands')fail('handover_private_endpoint');
  }
  return {...(input.mode?{mode:input.mode}:{}),memoir:input.memoir,operation:input.operation,predecessor,successor:{generation:s.generation,publicKey:publicSigningKey(s.publicKey),endpoint:s.endpoint,placement:s.placement}};
}
function base(document:UnitHandoverOffer|UnitHandoverStatement) {
  return reservation({...('mode' in document?{mode:document.mode}:{}),memoir:document.memoir,operation:document.operation,predecessor:document.predecessor,successor:document.successor});
}
function signature(value:unknown,key:JWK){return sign('sha256',Buffer.from(JSON.stringify(value)),createPrivateKey({key,format:'jwk'})).toString('base64url');}
function validSignature(value:unknown,sig:unknown,key:JWK) {
  try{return typeof sig==='string'&&/^[A-Za-z0-9_-]{80,100}$/.test(sig)&&verify('sha256',Buffer.from(JSON.stringify(value)),createPublicKey({key,format:'jwk'}),Buffer.from(sig,'base64url'));}catch{return false;}
}
function descriptor(directory:string){privateFile(join(directory,'unit.json'));return validateUnit(JSON.parse(readFileSync(join(directory,'unit.json'),'utf8')));}
function ensureDirectory(path:string){if(!existsSync(path)){checkedPath(path,true);mkdirSync(path,{mode:0o700});syncDirectory(dirname(path));}return privateDirectory(path);}
function immutable(path:string,value:unknown){
  if(Buffer.byteLength(JSON.stringify(value,null,2)+'\n')>256*1024)fail('handover_manifest_limit');
  if(existsSync(path)){if(!same(readPrivateConfiguration(path),value))fail('operation_key_reused');return;}
  // The final name is never a partially written receipt. Interrupted private
  // temporary evidence stays for inspection; exact retry can publish anew.
  const temporary=path+'.pending-'+randomUUID();writeNew(temporary,value);
  try{linkSync(temporary,path);}catch(error){
    if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;
    if(!same(readPrivateConfiguration(path),value))fail('operation_key_reused');
  }
  syncDirectory(dirname(path));unlinkSync(temporary);syncDirectory(dirname(path));
}
/** Deliberate initial private admin binding; never called by ordinary open.
 * It is a pin, not proof that a restored generation-1 copy is globally current. */
export function bindUnitPlacementAuthority(directory:string,input:{memoir:string;generation:number;privateKey:JWK}):UnitPlacementTrust {
  privateDirectory(directory);const unit=descriptor(directory);privateFile(join(directory,'unit.sqlite'));
  requireUnitHostPlacement(directory,unit);
  validateSigningKey(input.privateKey,true);
  if(unit.memoir!==input.memoir||unit.generation!==input.generation||input.generation!==1)fail('unit_generation_mismatch');
  const db=new DatabaseSync(join(directory,'unit.sqlite'),{readOnly:true});
  try{
    const raw=db.prepare("SELECT value FROM config WHERE key='unit-placement'").get();if(!raw)fail('unit_placement_missing');
    const p=parseUnitPlacement(raw.value,unit.memoir);if(p.generation!==input.generation)fail('unit_generation_mismatch');
    const path=join(directory,'placement-authority.json'),value={format:'memoir-placement-authority-1',memoir:input.memoir,generation:input.generation,privateKey:input.privateKey};
    if(p.lifecycle!=='active'&&!existsSync(path))fail('unit_fenced');
    immutable(path,value);return trust({memoir:input.memoir,generation:input.generation,publicKey:publicSigningKey(input.privateKey)});
  }finally{db.close();}
}
/** The independently configured predecessor pin and successor secret stay private.
 * This directory has no unit.json and cannot be opened as a serving unit. */
export function reserveUnitHandoverDestination(directory:string,input:Omit<UnitHandoverReservation,'successor'>&{successor:Omit<UnitSuccessor,'placement'>&{placement?:string};privateKey:JWK}):UnitHandoverReservation {
  const {privateKey,...request}=input;validateSigningKey(privateKey,true);
  const selector={memoir:request.memoir,generation:request.successor.generation};
  // Validate all caller-controlled inputs before publishing a reservation.
  const provisional=reservation({...request,successor:{...request.successor,placement:request.successor.placement??'0'.repeat(64)}});
  if(!same(publicSigningKey(privateKey),provisional.successor.publicKey))fail('handover_key_mismatch');
  const fresh=!existsSync(directory);
  const p=reserveUnitHostPlacement(directory,selector,fresh,p=>{
    if(request.successor.placement!==undefined&&request.successor.placement!==p.placement)fail('operation_key_reused');
    return reservation({...provisional,successor:{...provisional.successor,placement:p.placement}});
  });
  const r=reservation({...provisional,successor:{...provisional.successor,placement:p.placement}});
  const incoming=join(directory,'handover-in');ensureDirectory(incoming);
  immutable(join(incoming,'reservation.json'),{...r,privateKey});return r;
}
function loadReservation(directory:string){
  privateDirectory(directory);const raw=readPrivateConfiguration(join(directory,'handover-in','reservation.json'));
  const {privateKey,...rest}=raw,r=reservation(rest);validateSigningKey(privateKey,true);
  if(!same(publicSigningKey(privateKey),r.successor.publicKey))fail('handover_key_mismatch');
  const host=inspectUnitHostReservation(directory,{memoir:r.memoir,generation:r.successor.generation});
  if(host.placement.placement!==r.successor.placement||!same(readUnitHostOperation(directory,{memoir:r.memoir,generation:r.successor.generation},'reservation'),r))fail('handover_reservation_mismatch');
  return {r,privateKey:privateKey as JWK,host};
}
function validateSigned(signed:SignedHandover,pin:UnitPlacementTrust) {
  if(!fields(signed,['document','signature'])||!signed.document)fail('handover_statement');
  const d=signed.document,r=base(d);
  if(!same(r.predecessor,trust(pin)))fail('handover_predecessor');
  if(d.format==='memoir-handover-offer-1') {
    if(!fields(d,[...(r.mode?['mode']:[]),'format','memoir','operation','predecessor','successor']))fail('handover_statement');
  } else if(d.format==='memoir-handover-1') {
    if(!fields(d,[...(r.mode?['mode']:[]),'format','memoir','operation','predecessor','successor','unit','files','commitment']))fail('handover_statement');
    validateUnit(d.unit);
    if(d.unit.memoir!==r.memoir||d.unit.generation!==r.predecessor.generation||!Array.isArray(d.files)||!d.files.length||d.files.length>1024)fail('handover_statement');
    const names=new Set<string>();
    for(const f of d.files) {
      if(!fields(f,['path','sha256'])||typeof f.path!=='string'||!(/^(unit\.sqlite|creation|authority\.json|durable\/run_[a-f0-9]{32}\.sqlite)$/.test(f.path))||
        names.has(f.path)||typeof f.sha256!=='string'||!/^[a-f0-9]{64}$/.test(f.sha256))fail('handover_statement');
      names.add(f.path);
    }
    if(!names.has('unit.sqlite')||!names.has('creation')||d.commitment!==digest(JSON.stringify({unit:d.unit,files:d.files})))fail('handover_statement');
  }else fail('handover_statement');
  if(!validSignature(d,signed.signature,pin.publicKey))fail('handover_signature');return r;
}
function proofBody(challenge:UnitHandoverChallenge,endpoint:string) {
  return {format:'memoir-handover-proof-1' as const,phase:challenge.phase,nonce:challenge.nonce,endpoint,document:digest(JSON.stringify(challenge.signed.document))};
}
export function verifyUnitHandoverProof(challenge:UnitHandoverChallenge,proof:UnitHandoverProof,successor:UnitSuccessor) {
  const body=proofBody(challenge,successor.endpoint);
  if(!fields(proof,['format','phase','nonce','endpoint','document','signature'])||!same({...proof,signature:undefined},{...body,signature:undefined})||
    !validSignature(body,proof.signature,successor.publicKey))fail('handover_destination_proof');
  return proof;
}
function verifyPackageMetadata(pkg:UnitHandoverPackage,pin:UnitPlacementTrust) {
  if(pkg.signed?.document?.format!=='memoir-handover-1')fail('handover_statement');
  const r=validateSigned(pkg.signed,pin),p=pkg.permission;
  if(r.mode==='private-pull'){
    if(pkg.movement!==null)fail('lifecycle_notice');
  }else{
    if(!pkg.movement)fail('lifecycle_notice');
    validateUnitMovement(pkg.movement);
    if(!same(pkg.movement.document,{format:'memoir-movement-1',...r,handover:digest(JSON.stringify(pkg.signed.document)),commitment:pkg.signed.document.commitment}))fail('lifecycle_notice');
  }
  if(!p||p.challenge.phase!=='reserved'||p.challenge.signed.document.format!=='memoir-handover-offer-1'||!same(validateSigned(p.challenge.signed,pin),r))fail('handover_destination_proof');
  verifyUnitHandoverProof(p.challenge,p.proof,r.successor);
  return r;
}
export function inspectPrivatePackage(directory:string,pkg:UnitHandoverPackage){
  const {r}=loadReservation(directory);
  if(r.mode!=='private-pull'||!same(verifyPackageMetadata(pkg,r.predecessor),r))fail('handover_private_only');
  return {files:pkg.signed.document.files,commitment:pkg.signed.document.commitment};
}
function verifyPackage(pkg:UnitHandoverPackage,pin:UnitPlacementTrust) {
  const r=verifyPackageMetadata(pkg,pin);
  inspectHandoverSnapshot(pkg.directory,pkg.signed.document.files,pkg.signed.document.unit,r.operation,r.mode==='private-pull');
  return r;
}
/** A dedicated credential-free endpoint calls this helper. Only an administrator
 * reservation can authorize a reply. No normal memoir/account request is served. */
export function answerUnitHandoverChallenge(directory:string,challenge:UnitHandoverChallenge):UnitHandoverProof {
  return answerChallenge(directory,challenge,undefined);
}
function answerChallenge(directory:string,challenge:UnitHandoverChallenge,mode:UnitHandoverReservation['mode']):UnitHandoverProof {
  if(!fields(challenge,['phase','nonce','signed'])||!['reserved','staged'].includes(challenge.phase)||typeof challenge.nonce!=='string'||!/^[a-f0-9]{64}$/.test(challenge.nonce))fail('handover_challenge');
  const {r,privateKey}=loadReservation(directory);
  if(r.mode!==mode||!same(validateSigned(challenge.signed,r.predecessor),r))fail('operation_key_reused');
  if(challenge.phase==='staged') {
    const stage=readPrivateConfiguration(join(directory,'handover-in','staged.json')) as UnitHandoverPackage;
    if(!same(stage.signed,challenge.signed))fail('handover_stage_mismatch');
    verifyPackage({...stage,directory:join(directory,'handover-in','received')},r.predecessor);
  }
  const body=proofBody(challenge,r.successor.endpoint);return {...body,signature:signature(body,privateKey)};
}
async function challengeEndpoint(signed:SignedHandover,phase:'reserved'|'staged') {
  if(signed.document.mode)fail('handover_private_only');
  const challenge:UnitHandoverChallenge={phase,nonce:randomBytes(32).toString('hex'),signed},endpoint=signed.document.successor.endpoint;
  let proof:UnitHandoverProof;
  try{
    const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10_000),headers:{'content-type':'application/json'},body:JSON.stringify(challenge)});
    if(!response.ok||!response.body)fail('handover_destination_unavailable');
    const reader=response.body.getReader(),parts:Uint8Array[]=[];let size=0;
    for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>16*1024){await reader.cancel();fail('handover_destination_proof');}parts.push(part.value);}
    proof=JSON.parse(Buffer.concat(parts).toString('utf8'));
  }catch{fail('handover_destination_unavailable');}
  verifyUnitHandoverProof(challenge,proof!,signed.document.successor);return {challenge,proof:proof!};
}
/** Stops no process itself. Caller attests all reader/processor/runtime writers
 * stopped. Cooperative processor ownership, settled records, post-fence checks
 * and SQLite-native snapshots enforce the observable parts of that boundary. */
export interface HandoverPreparation {memoir:string;generation:number;operation:string;successor:UnitSuccessor;processesStopped:true;}
function sourceSelection(directory:string,input:HandoverPreparation,mode?:'private-pull'){
  if(input.processesStopped!==true)fail('handover_processes_not_stopped');
  privateDirectory(directory);const unit=descriptor(directory);privateFile(join(directory,'unit.sqlite'));
  requireUnitHostPlacement(directory,unit,input.operation);
  const authority=readPrivateConfiguration(join(directory,'placement-authority.json'));
  if(authority.format!=='memoir-placement-authority-1'||authority.memoir!==input.memoir||authority.generation!==input.generation||unit.memoir!==input.memoir||unit.generation!==input.generation)fail('handover_predecessor');
  validateSigningKey(authority.privateKey,true);
  const r=reservation({...(mode?{mode}:{}),memoir:input.memoir,operation:input.operation,predecessor:trust({memoir:input.memoir,generation:input.generation,publicKey:publicSigningKey(authority.privateKey)}),successor:input.successor});
  return {unit,authority,r};
}
export function prepareUnitHandover(directory:string,input:HandoverPreparation){
  return prepare(directory,input);
}
async function prepare(directory:string,input:HandoverPreparation,reply?:PrivateReply):Promise<UnitHandoverPackage>{
  const {unit,authority,r}=sourceSelection(directory,input,reply?'private-pull':undefined);
  const privatePermission=reply&&checkPrivateReply(r,reply,'reserved');
  const release=ownLocalInstance(directory,'recovery');
  try{
    requireUnitHostPlacement(directory,unit,input.operation);
    retainUnitHostOperation(directory,unit,'handover-request',r);
    const hostComplete=readUnitHostOperation(directory,unit,'prepared');
    const operationDirectory=join(directory,'handover'),request=join(operationDirectory,'request.json'),complete=join(operationDirectory,'prepared.json');
    if(existsSync(request)&&!same(readPrivateConfiguration(request),r))fail('operation_key_reused');
    if(hostComplete!==undefined) {
      const pkg=hostComplete as UnitHandoverPackage;verifyPackage(pkg,r.predecessor);
      if(!same(base(pkg.signed.document),r))fail('operation_key_reused');
      // Revalidate the current source too; a copied old receipt is no freshness proof.
      const db=new DatabaseSync(join(directory,'unit.sqlite'),{readOnly:true});
      try{inventoryHandoverFiles(directory,db,unit,r.operation,r.mode==='private-pull');}finally{db.close();}
      // The receipt preserves the original possession observation. This is
      // not fresh endpoint authentication or permission to forward credentials.
      ensureDirectory(operationDirectory);immutable(request,r);immutable(complete,pkg);return pkg;
    }
    if(existsSync(complete))fail('handover_host_commitment_missing');
    let db=new DatabaseSync(join(directory,'unit.sqlite'),{readOnly:true});
    try{inventoryHandoverFiles(directory,db,unit,undefined,r.mode==='private-pull');}finally{db.close();}
    ensureDirectory(operationDirectory);immutable(request,r);
    const offer:UnitHandoverOffer={format:'memoir-handover-offer-1',...r};
    const permission=privatePermission??await challengeEndpoint({document:offer,signature:signature(offer,authority.privateKey)},'reserved');
    if(reply&&Date.now()>=reply.ticket.expires)fail('handover_private_challenge');
    fenceUnitSource(directory,{memoir:r.memoir,generation:r.predecessor.generation,operation:r.operation});
    db=new DatabaseSync(join(directory,'unit.sqlite'),{readOnly:true});
    const target=join(operationDirectory,`snapshot-${randomUUID()}`);
    let files:HandoverFile[];
    try{files=buildHandoverFiles(directory,target,inventoryHandoverFiles(directory,db,unit,r.operation,r.mode==='private-pull'));}finally{db.close();}
    inspectHandoverSnapshot(target,files,unit,r.operation,r.mode==='private-pull');
    const statement:UnitHandoverStatement={format:'memoir-handover-1',...r,unit,files,commitment:digest(JSON.stringify({unit,files}))};
    const movement={format:'memoir-movement-1' as const,...r,handover:digest(JSON.stringify(statement)),commitment:statement.commitment};
    const pkg:UnitHandoverPackage={directory:target,signed:{document:statement,signature:signature(statement,authority.privateKey)},permission,
      movement:r.mode?null:{document:movement,signature:signLifecycle(movement,authority.privateKey)}};
    validateSigned(pkg.signed,r.predecessor);retainUnitHostOperation(directory,unit,'prepared',pkg);immutable(complete,pkg);return pkg;
  }finally{release();}
}
/** Only an already verified reservation can receive credential-bearing files.
 * Copy attempts are retained on interruption; the verified directory publishes
 * atomically. Exact retry rechecks bytes and never overwrites another operation. */
export function stageUnitHandover(directory:string,pkg:UnitHandoverPackage) {
  const {r}=loadReservation(directory);
  if(!same(validateSigned(pkg.signed,r.predecessor),r))fail('operation_key_reused');
  verifyPackage(pkg,r.predecessor);
  immutable(join(directory,'handover-in','stage-request.json'),pkg.signed);
  const received=join(directory,'handover-in','received'),complete=join(directory,'handover-in','staged.json');
  if(existsSync(complete)) {
    const previous=readPrivateConfiguration(complete) as UnitHandoverPackage;
    if(!same(previous.signed,pkg.signed))fail('operation_key_reused');
    verifyPackage({...previous,directory:received},r.predecessor);return {state:'staged' as const,memoir:r.memoir,generation:r.successor.generation,commitment:pkg.signed.document.commitment};
  }
  if(!existsSync(received)) {
    const attempt=join(directory,'handover-in',`receiving-${randomUUID()}`);ensureDirectory(attempt);
    for(const file of pkg.signed.document.files) {
      if(file.path.startsWith('durable/'))ensureDirectory(join(attempt,'durable'));
      copyPrivate(join(pkg.directory,file.path),join(attempt,file.path));
    }
    verifyPackage({...pkg,directory:attempt},r.predecessor);renameSync(attempt,received);syncDirectory(directory);
  }
  verifyPackage({...pkg,directory:received},r.predecessor);
  immutable(complete,{...pkg,directory:received});
  return {state:'staged' as const,memoir:r.memoir,generation:r.successor.generation,commitment:pkg.signed.document.commitment};
}
/** Fresh on-demand endpoint proof of the actual retained staged commitment.
 * This returns no route activation or credential-forwarding operation. */
export async function verifyStagedUnitHandover(pkg:UnitHandoverPackage) {
  return challengeEndpoint(pkg.signed,'staged');
}

function activationStatement(signed:SignedHandover<UnitHandoverStatement>):UnitActivationStatement {
  const d=signed.document;return {format:'memoir-handover-activation-1',memoir:d.memoir,operation:d.operation,generation:d.successor.generation,
    placement:d.successor.placement,handover:digest(JSON.stringify(d)),commitment:d.commitment};
}
function validateActivation(receipt:SignedUnitActivation,signed:SignedHandover<UnitHandoverStatement>){
  if(!fields(receipt,['document','signature'])||!same(receipt.document,activationStatement(signed))||!validSignature(receipt.document,receipt.signature,signed.document.successor.publicKey))fail('handover_activation_receipt');return receipt;
}
interface UnitInstallation {directory:string;files:HandoverFile[];signed:SignedHandover<UnitHandoverStatement>;receipt:SignedUnitActivation;unit:UnitDescriptor;}
/** Verified private installation. Frozen incoming artifacts remain unchanged;
 * only a working copy's placement field advances. Host activation and head are
 * one final transaction, so interruption never admits a half-installed unit. */
type ActivationInput={memoir:string;operation:string;commitment:string;processesStopped:true};
export function activateUnitHandover(directory:string,input:ActivationInput){
  return activate(directory,input);
}
async function activate(directory:string,input:ActivationInput,permit?:PrivatePermit) {
  if(input.processesStopped!==true)fail('handover_processes_not_stopped');
  const {r,privateKey,host}=loadReservation(directory),selector={memoir:r.memoir,generation:r.successor.generation};
  if(r.mode==='private-pull'){
    if(!permit||!validSignature(permit.document,permit.signature,r.predecessor.publicKey)||
      !same(permit.document,permitDocument(r,input.commitment)))fail('handover_private_activation');
  }else if(permit)fail('handover_private_activation');
  if(input.memoir!==r.memoir||input.operation!==r.operation||!(/^[a-f0-9]{64}$/.test(input.commitment)))fail('operation_key_reused');
  // Completed operations consult host authority and current disposition, never
  // old source bytes or current mutable content. A held/later head stays so.
  function completed(current:typeof host){
    if(!current.activation)return;
    const incoming=readUnitHostOperation(directory,selector,'incoming') as SignedHandover<UnitHandoverStatement>;
    if(!incoming||incoming.document.commitment!==input.commitment||!same(validateSigned(incoming,r.predecessor),r))fail('operation_key_reused');
    const receipt=validateActivation(current.activation.receipt as SignedUnitActivation,incoming);
    const unit={...incoming.document.unit,generation:r.successor.generation,lifecycle:'active' as const};
    // Missing head is a damaged catalog, not a replayable precommit state.
    if(!current.head)fail('unit_host_missing');
    if(unitHostDisposition(directory,unit)==='active')requireUnitHostPlacement(directory,unit);
    return {state:unitHostDisposition(directory,unit),unit,receipt};
  }
  const prior=completed(host);if(prior)return prior;
  if(host.head&&host.head.generation>=selector.generation)fail('unit_host_invalid');
  if(host.hold||host.retired)fail('unit_fenced');
  const pkg=readPrivateConfiguration(join(directory,'handover-in','staged.json')) as UnitHandoverPackage;
  if(pkg.signed.document.commitment!==input.commitment||!same(verifyPackage({...pkg,directory:join(directory,'handover-in','received')},r.predecessor),r))fail('operation_key_reused');
  // Public activation also proves reachability now. Private activation has
  // checked the source permit and rechecked the locally staged bytes above.
  if(!r.mode)await verifyStagedUnitHandover(pkg);
  const release=ownLocalInstance(directory,'recovery');
  try{
    // A concurrent activation may have committed while the proof was in flight.
    const raced=completed(inspectUnitHostReservation(directory,selector));if(raced)return raced;
    // Serialize private-file installation through the existing local ownership
    // primitive, while the catalog transaction remains short and independent.
    let install=readUnitHostOperation(directory,selector,'installation') as UnitInstallation|undefined;
    if(!install){
      const target=join(directory,'handover-in','install-'+randomUUID());ensureDirectory(target);
      for(const file of pkg.signed.document.files){if(file.path.startsWith('durable/'))ensureDirectory(join(target,'durable'));copyPrivate(join(directory,'handover-in','received',file.path),join(target,file.path));}
      inspectHandoverSnapshot(target,pkg.signed.document.files,pkg.signed.document.unit,r.operation,r.mode==='private-pull');
      const unit:UnitDescriptor={...pkg.signed.document.unit,generation:r.successor.generation,lifecycle:'active'};
      const db=new DatabaseSync(join(target,'unit.sqlite'));
      try{
        db.exec('PRAGMA synchronous=FULL; BEGIN IMMEDIATE');const current=db.prepare("SELECT value FROM config WHERE key='unit-placement'").get();
        if(!current)fail('unit_placement_missing');const prior=parseUnitPlacement(current.value,r.memoir);
        if(prior.lifecycle!=='fenced'||prior.generation!==r.predecessor.generation||prior.operation!==r.operation)fail('handover_fence_mismatch');
        const next=JSON.stringify({memoir:r.memoir,generation:r.successor.generation,lifecycle:'active'});
        db.function('unit_host_admitted',()=>0);db.function('unit_placement_change',(before,after)=>String(before)===String(current.value)&&String(after)===next?1:0);
        db.prepare("UPDATE config SET value=? WHERE key='unit-placement'").run(next);db.exec('COMMIT');
      }catch(error){if(db.isTransaction)db.exec('ROLLBACK');throw error;}finally{db.close();}
      syncFile(join(target,'unit.sqlite'));
      writeNew(join(target,'unit.json'),unit);writeNew(join(target,'host-placement.json'),host.placement);
      writeNew(join(target,'placement-authority.json'),{format:'memoir-placement-authority-1',memoir:r.memoir,generation:r.successor.generation,privateKey});syncDirectory(target);
      const statement=activationStatement(pkg.signed),receipt={document:statement,signature:signature(statement,privateKey)};
      const paths=[...pkg.signed.document.files.map(f=>f.path),'unit.json','host-placement.json','placement-authority.json'].sort();
      install={directory:target,files:paths.map(path=>({path,sha256:fileDigest(join(target,path))})),signed:pkg.signed,receipt,unit};
      if(pkg.movement)retainUnitHostOperation(directory,selector,'movement',pkg.movement);
      retainUnitHostOperation(directory,selector,'incoming',pkg.signed);retainUnitHostOperation(directory,selector,'installation',install);
    }
    if(!same(install.signed,pkg.signed))fail('operation_key_reused');validateActivation(install.receipt,pkg.signed);
    // Before the host's final commit no ordinary writer can mutate these files.
    // Exact retries finish partial file delivery without overwriting anything.
    for(const file of install.files){
      if(file.path.startsWith('durable/'))ensureDirectory(join(directory,'durable'));
      const target=join(directory,file.path);
      if(existsSync(target)){if(fileDigest(target)!==file.sha256)fail('handover_installation_changed');}
      else {const staged=join(install.directory,file.path);if(fileDigest(staged)!==file.sha256)fail('handover_artifact_mismatch');renameSync(staged,target);syncDirectory(dirname(staged));syncDirectory(dirname(target));}
    }
    const creation=readFileSync(join(directory,'creation'),'utf8');
    activateUnitHostPlacement(directory,install.unit,creation,install.receipt);
    return {state:'active' as const,unit:install.unit,receipt:install.receipt};
  }finally{release();}
}
/** Retire one old placement, never the continuing memoir identity. All content
 * remains held for the separately authorized retention/erasure procedure. */
export function retireUnitHandoverSource(directory:string,receipt:SignedUnitActivation){
  const unit=descriptor(directory),host=requireUnitHostPlacement(directory,unit,receipt.document?.operation);
  const pkg=readUnitHostOperation(directory,unit,'prepared') as UnitHandoverPackage;
  if(!pkg||!host.hold||host.hold.kind!=='fenced')fail('handover_host_commitment_missing');
  validateSigned(pkg.signed,{memoir:unit.memoir,generation:unit.generation,publicKey:pkg.signed.document.predecessor.publicKey});validateActivation(receipt,pkg.signed);
  if(host.hold.operation!==pkg.signed.document.operation)fail('handover_fence_mismatch');
  retainUnitHostOperation(directory,unit,'retired',receipt);
  return {state:'retired' as const,memoir:unit.memoir,generation:unit.generation,successor:pkg.signed.document.successor};
}

// Private-pull control messages travel through the operator's authenticated
// channel. Neither placement signs a public movement or calls the Mac address.
interface PrivateTicket {challenge:UnitHandoverChallenge;expires:number;signature:string;}
interface PrivateReply {ticket:PrivateTicket;proof:UnitHandoverProof;}
function ticketDocument(challenge:UnitHandoverChallenge,expires:number){
  return {format:'memoir-private-challenge-1',challenge,expires};
}
function permitDocument(r:UnitHandoverReservation,commitment:string){
  return {format:'memoir-private-activation-permit-1',reservation:r,commitment};
}
interface PrivatePermit {document:ReturnType<typeof permitDocument>;signature:string;}
function verifyTicket(r:UnitHandoverReservation,ticket:PrivateTicket,phase:UnitHandoverChallenge['phase']){
  if(!fields(ticket,['challenge','expires','signature']))fail('handover_private_challenge');
  const {challenge,expires}=ticket;
  if(!fields(challenge,['signed','nonce','phase'])||challenge.phase!==phase||!/^[a-f0-9]{64}$/.test(challenge.nonce)||
    !Number.isSafeInteger(expires)||expires<=Date.now()||
    !validSignature(ticketDocument(challenge,expires),ticket.signature,r.predecessor.publicKey)||
    !same(validateSigned(challenge.signed,r.predecessor),r)||
    challenge.signed.document.format!==(phase==='reserved'?'memoir-handover-offer-1':'memoir-handover-1'))fail('handover_private_challenge');
}
function checkPrivateReply(r:UnitHandoverReservation,reply:PrivateReply,phase:UnitHandoverChallenge['phase']){
  if(!fields(reply,['ticket','proof']))fail('handover_destination_proof');
  verifyTicket(r,reply.ticket,phase);
  const challenge=reply.ticket.challenge;
  return {challenge,proof:verifyUnitHandoverProof(challenge,reply.proof,r.successor)};
}
export function issuePrivateChallenge(directory:string,input:HandoverPreparation,phase:UnitHandoverChallenge['phase']):PrivateTicket{
  const {unit,r,authority}=sourceSelection(directory,input,'private-pull');
  // Bind the independently selected destination and mode before either path can fence.
  if(phase==='reserved')retainUnitHostOperation(directory,unit,'handover-request',r);
  const document:UnitHandoverOffer={format:'memoir-handover-offer-1',...r};
  let signed:SignedHandover={document,signature:signature(document,authority.privateKey)};
  if(phase==='staged'){
    const pkg=readUnitHostOperation(directory,unit,'prepared') as UnitHandoverPackage|undefined;
    if(!pkg||!same(validateSigned(pkg.signed,r.predecessor),r))fail('handover_host_commitment_missing');
    signed=pkg.signed;
  }
  const challenge={phase,signed,nonce:randomBytes(32).toString('hex')},expires=Date.now()+5*60_000;
  return {challenge,expires,signature:signature(ticketDocument(challenge,expires),authority.privateKey)};
}
export function answerPrivateChallenge(directory:string,ticket:PrivateTicket):PrivateReply{
  const {r}=loadReservation(directory);
  if(r.mode!=='private-pull')fail('handover_private_only');
  verifyTicket(r,ticket,ticket.challenge?.phase);
  return {ticket,proof:answerChallenge(directory,ticket.challenge,'private-pull')};
}
export function preparePrivateHandover(directory:string,input:HandoverPreparation,reply:PrivateReply){
  if(!reply)fail('handover_destination_proof');
  return prepare(directory,input,reply);
}
export function confirmPrivateStage(directory:string,input:HandoverPreparation,reply:PrivateReply):PrivatePermit{
  const {unit,r,authority}=sourceSelection(directory,input,'private-pull');
  const {challenge}=checkPrivateReply(r,reply,'staged');
  const pkg=readUnitHostOperation(directory,unit,'prepared') as UnitHandoverPackage|undefined;
  if(!pkg||!same(pkg.signed,challenge.signed))fail('handover_stage_mismatch');
  const document=permitDocument(r,pkg.signed.document.commitment);
  return {document,signature:signature(document,authority.privateKey)};
}
export function activatePrivateHandover(directory:string,input:ActivationInput,permit:PrivatePermit){
  if(!permit)fail('handover_private_activation');
  return activate(directory,input,permit);
}

/** Verify private activation for local identity checks. No public movement
 * notice exists for this generation, including for older recipient software. */
export function privateActivatedReservation(directory:string,unit:UnitDescriptor){
  if(unit.generation===1)return;
  const incoming=readUnitHostOperation(directory,unit,'incoming') as SignedHandover<UnitHandoverStatement>|undefined;
  if(incoming?.document?.mode!=='private-pull')return;
  const {r,host}=loadReservation(directory);
  if(r.mode!=='private-pull'||unit.memoir!==r.memoir||unit.generation!==r.successor.generation||
    !same(validateSigned(incoming,r.predecessor),r)||!host.activation)fail('handover_reservation_mismatch');
  validateActivation(host.activation.receipt as SignedUnitActivation,incoming);
  return r;
}
