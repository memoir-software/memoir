/** Private lifecycle producer and recipient reconciliation. No polling or content access. */
import {DatabaseSync} from 'node:sqlite';
import {existsSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {privateFile,privateDirectory,syncDirectory} from './private-files.ts';
import {readPrivateConfiguration,validateSigningKey} from './private-configuration.ts';
import {publicSigningKey} from './private-configuration.ts';
import {validateUnit,type UnitDescriptor} from './unit-descriptor.ts';
import {requireUnitHostPlacement,inspectUnitHostReservation,readUnitHostOperation,readUnitHostAddress,advanceUnitHostAddress} from './unit-placement.ts';
import {privateActivatedReservation} from './unit-handover.ts';
import {digest,fail} from './store.ts';
import {validateMovementNotice,validateLifecycleIdentity,validateLifecycleNotice,validateLifecycleState,validateAddressNotice,verifyAddressNotice,validateDeletionNotice,lifecycleIdentity,lifecycleAddressEndpoint,requireActiveLifecycleRoute,isUnitDeletedRoute,isUnitDeletionNotice,isUnitAddressNotice,sameLifecycle,lifecycleFields,placementProofBody,signLifecycle,type UnitLifecycleIdentity,type UnitLifecycleRoute,type UnitMovementNotice,type UnitAddressNotice,type UnitAddress,type UnitRouteAddress,type UnitPlacementChallenge,type UnitLifecycleNotice,type UnitLifecycleState,type UnitDeletionNotice,type UnitDeletedRoute} from './unit-lifecycle-contract.ts';
import type {JWK} from 'jose';
export * from './unit-lifecycle-contract.ts';
function descriptor(directory:string){privateDirectory(directory);return validateUnit(readPrivateConfiguration(join(directory,'unit.json')));}
export function unitMovementNotice(directory:string):UnitMovementNotice {
  const unit=descriptor(directory),s=inspectUnitHostReservation(directory,unit);
  if(privateActivatedReservation(directory,unit))fail('handover_private_only');
  const movement=readUnitHostOperation(directory,unit,'movement');
  const notice={movement,activation:s.activation?.receipt} as UnitMovementNotice;const route=validateMovementNotice(notice);
  if(!s.activation||route.memoir!==unit.memoir||route.generation!==unit.generation||route.placement!==s.placement.placement||!sameLifecycle(s.activation.placement,s.placement))fail('lifecycle_notice');return notice;
}
function placementKey(directory:string,unit:UnitDescriptor):JWK {
  const authority=readPrivateConfiguration(join(directory,'placement-authority.json'));validateSigningKey(authority.privateKey,true);
  if(authority.format!=='memoir-placement-authority-1'||authority.memoir!==unit.memoir||authority.generation!==unit.generation)fail('lifecycle_authority');
  return authority.privateKey;
}
/** The address this placement publishes: its newest signed statement, otherwise
 * a successor's initial address from the movement its predecessor signed. */
export function unitCurrentAddress(directory:string):UnitRouteAddress|undefined {
  const unit=descriptor(directory),stored=readUnitHostAddress(directory,unit);
  const local=privateActivatedReservation(directory,unit);
  if(local)return {endpoint:local.successor.endpoint,sequence:0};
  if(stored)return {endpoint:stored.document.endpoint,sequence:stored.document.sequence};
  return unit.generation>1?validateMovementNotice(unitMovementNotice(directory)).address:undefined;
}
/** Private administration: publish a newer address within this generation. The
 * placement key signs it, so recipients accept it without repinning. */
export function changeUnitAddress(directory:string,input:{memoir:string;generation:number;sequence:number;endpoint:string}):UnitAddressNotice {
  if(!lifecycleFields(input,['memoir','generation','sequence','endpoint'])||!Number.isSafeInteger(input.sequence)||input.sequence<1||!lifecycleAddressEndpoint(input.endpoint))fail('lifecycle_admin_inputs');
  const unit=descriptor(directory);if(unit.memoir!==input.memoir||unit.generation!==input.generation)fail('unit_generation_mismatch');
  const s=requireUnitHostPlacement(directory,unit),key=placementKey(directory,unit);
  const identity:UnitLifecycleIdentity={memoir:unit.memoir,generation:unit.generation,publicKey:publicSigningKey(key),placement:s.placement.placement};
  if(unit.generation>1&&!sameLifecycle(lifecycleIdentity(validateMovementNotice(unitMovementNotice(directory))),identity))fail('lifecycle_authority');
  const document:UnitAddress={format:'memoir-address-1',memoir:unit.memoir,generation:unit.generation,placement:s.placement.placement,sequence:input.sequence,endpoint:input.endpoint};
  const notice:UnitAddressNotice={address:{document,signature:signLifecycle(document,key)}};verifyAddressNotice(notice,identity);
  return {address:advanceUnitHostAddress(directory,unit,notice.address)};
}
export function unitAddressNotice(directory:string):UnitAddressNotice {
  const unit=descriptor(directory),stored=readUnitHostAddress(directory,unit);if(!stored)fail('lifecycle_unknown');
  const notice={address:stored};validateAddressNotice(notice);return notice;
}
/** The host compares the address the caller says it called with its own
 * configured address. A relayed challenge therefore names the wrong address. */
export function answerUnitPlacementChallenge(directory:string,endpoint:string,c:UnitPlacementChallenge){
  if(!lifecycleFields(c,['operation','nonce','identity','endpoint'])||c.operation!=='unit_placement_proof'||typeof c.nonce!=='string'||!/^[a-f0-9]{64}$/.test(c.nonce)||c.endpoint!==endpoint)fail('lifecycle_challenge');
  const identity=validateLifecycleIdentity(c.identity),unit=descriptor(directory),s=requireUnitHostPlacement(directory,unit),key=placementKey(directory,unit);
  const actual={memoir:unit.memoir,generation:unit.generation,publicKey:publicSigningKey(key),placement:s.placement.placement};
  if(!sameLifecycle(identity,actual))fail('lifecycle_challenge');
  const local=privateActivatedReservation(directory,unit);
  if(local&&(!sameLifecycle(local.successor.publicKey,actual.publicKey)||local.successor.endpoint!==endpoint))fail('lifecycle_challenge');
  // A successor's identity was bound by its predecessor; initial identities are
  // independently configured administrator pins.
  if(unit.generation>1&&!local&&!sameLifecycle(lifecycleIdentity(validateMovementNotice(unitMovementNotice(directory))),identity))fail('lifecycle_challenge');
  const published=local?undefined:unitCurrentAddress(directory);if(published&&published.endpoint!==endpoint)fail('lifecycle_address_mismatch');
  const body=placementProofBody(c);return {...body,signature:signLifecycle(body,key)};
}
const tables='addresses,concerns,pins,recipients,routes,transitions';
function database<T>(path:string,write:boolean,fn:(db:DatabaseSync)=>T,initialize=false){
  privateDirectory(dirname(path));privateFile(path);const db=new DatabaseSync(path,{readOnly:!write});
  try{db.exec('PRAGMA busy_timeout=5000');if(write)db.exec('PRAGMA synchronous=FULL');db.exec(write?'BEGIN IMMEDIATE':'BEGIN');
    if(initialize)db.exec(`CREATE TABLE pins(memoir TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE routes(memoir TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE transitions(memoir TEXT NOT NULL,generation INTEGER NOT NULL,value TEXT NOT NULL,PRIMARY KEY(memoir,generation));
      CREATE TABLE addresses(memoir TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE recipients(source TEXT NOT NULL,recipient TEXT NOT NULL,PRIMARY KEY(recipient,source));
      CREATE TABLE concerns(source TEXT NOT NULL,recipient TEXT NOT NULL,value TEXT NOT NULL,message TEXT,PRIMARY KEY(recipient,source));`);
    else if(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r=>r.name).join()!==tables)fail('lifecycle_state');
    const result=fn(db);db.exec('COMMIT');return result;
  }catch(error){if(db.isTransaction)db.exec('ROLLBACK');throw error;}finally{db.close();}
}
function addressed<T extends UnitLifecycleState>(state:T,address:UnitRouteAddress|undefined):T {const {address:_,...rest}=state;return (address?{...rest,address}:rest) as T;}
/** Rebuild the retained chain from its independent pin; no row is a substitute
 * for the exact terminal or active head. Missing state never permits repinning.
 * One retained address, the newest signed by the last active identity, applies. */
function retainedRoute(db:DatabaseSync,memoir:string):UnitLifecycleState|undefined {
  const pin=db.prepare('SELECT value FROM pins WHERE memoir=?').get(memoir),head=db.prepare('SELECT value FROM routes WHERE memoir=?').get(memoir);
  const transitions=db.prepare('SELECT generation,value FROM transitions WHERE memoir=? ORDER BY generation').all(memoir),stored=db.prepare('SELECT value FROM addresses WHERE memoir=?').get(memoir);
  if(!pin){
    if(head||transitions.length||stored||db.prepare('SELECT 1 FROM recipients WHERE source=? LIMIT 1').get(memoir)||db.prepare('SELECT 1 FROM concerns WHERE source=? LIMIT 1').get(memoir))fail('lifecycle_state');return;
  }
  let identity=validateLifecycleIdentity(JSON.parse(String(pin.value))),address:UnitRouteAddress|undefined,terminal:UnitDeletedRoute|undefined;
  if(identity.memoir!==memoir)fail('lifecycle_state');
  for(const row of transitions){
    const notice=JSON.parse(String(row.value)) as UnitLifecycleNotice;
    if(terminal||isUnitAddressNotice(notice)||!follows(identity,notice))fail('lifecycle_state');
    if(isUnitDeletionNotice(notice)){terminal=validateDeletionNotice(notice);if(terminal.memoir!==memoir||terminal.generation!==row.generation)fail('lifecycle_state');continue;}
    const next=validateMovementNotice(notice);if(next.memoir!==memoir||next.generation!==row.generation)fail('lifecycle_state');identity=lifecycleIdentity(next);address=next.address;
  }
  if(stored){
    const notice={address:JSON.parse(String(stored.value))} as UnitAddressNotice,a=verifyAddressNotice(notice,identity);
    if(address&&a.sequence<=address.sequence)fail('lifecycle_state');address=a;
  }
  const current=addressed<UnitLifecycleState>(terminal??identity,address);
  if(!head||!sameLifecycle(validateLifecycleState(JSON.parse(String(head.value))),current))fail('lifecycle_state');
  if(isUnitDeletedRoute(current))for(const r of db.prepare('SELECT recipient FROM recipients WHERE source=?').all(memoir)){
    const recipient=String(r.recipient),obligation=db.prepare('SELECT value FROM concerns WHERE source=? AND recipient=?').get(memoir,recipient);
    if(!obligation||!sameLifecycle(JSON.parse(String(obligation.value)),concernFor(current,recipient)))fail('lifecycle_state');
  }return current;
}
function follows(identity:UnitLifecycleIdentity,notice:UnitMovementNotice|UnitDeletionNotice){
  if(isUnitDeletionNotice(notice))return sameLifecycle(notice.deletion.document.predecessor,identity);
  const p=notice.movement.document.predecessor;return p.generation===identity.generation&&sameLifecycle(p.publicKey,identity.publicKey);
}
export interface UnitLifecycleConcern {source:string;recipient:string;key:string;notice:UnitDeletionNotice;}
function concernFor(state:UnitDeletedRoute,recipient:string):UnitLifecycleConcern {return {source:state.memoir,recipient,key:digest(JSON.stringify([recipient,state.memoir,state.notice])),notice:state.notice};}
function queueConcern(db:DatabaseSync,state:UnitLifecycleState,recipient:string){
  if(!isUnitDeletedRoute(state))return;
  const concern=concernFor(state,recipient);
  const old=db.prepare('SELECT value FROM concerns WHERE source=? AND recipient=?').get(state.memoir,recipient);
  if(old){if(!sameLifecycle(JSON.parse(String(old.value)),concern))fail('lifecycle_state');return;}
  db.prepare('INSERT INTO concerns(source,recipient,value) VALUES(?,?,?)').run(state.memoir,recipient,JSON.stringify(concern));
}
/** Explicit initial administrative pin of an identity, never of an address.
 * Existing identities cannot be repinned. */
export function registerUnitLifecycleRoute(path:string,input:UnitLifecycleIdentity){
  const identity=validateLifecycleIdentity(input);privateDirectory(dirname(path));
  const fresh=!existsSync(path);
  if(fresh){writeFileSync(path,'',{mode:0o600,flag:'wx'});syncDirectory(dirname(path));}
  return database(path,true,db=>{
    // An exact retry is inert while that identity is still current, whatever
    // its accepted address; after a move or deletion the old pin conflicts.
    const old=retainedRoute(db,identity.memoir);
    if(old){if(isUnitDeletedRoute(old)||!sameLifecycle(lifecycleIdentity(old),identity))fail('lifecycle_pin_conflict');return identity;}
    db.prepare('INSERT INTO pins VALUES(?,?)').run(identity.memoir,JSON.stringify(identity));
    db.prepare('INSERT INTO routes VALUES(?,?)').run(identity.memoir,JSON.stringify(identity));return identity;
  },fresh);
}
export function inspectUnitLifecycleRoute(path:string,memoir:string):UnitLifecycleState|undefined {
  return database(path,false,db=>retainedRoute(db,memoir));
}
export function resolveUnitLifecycleRoute(path:string,memoir:string):UnitLifecycleRoute|undefined {
  const state=inspectUnitLifecycleRoute(path,memoir);return state&&requireActiveLifecycleRoute(state);
}
/** A configured connection needs an accepted address, even for a known terminal
 * route, which keeps its last address only as a label for local refusal. */
export function configuredUnitLifecycleRoute(path:string,memoir:string):UnitLifecycleState|undefined {
  const state=inspectUnitLifecycleRoute(path,memoir);return state?.address?state:undefined;
}
/** Register only an explicitly configured receiving memoir, not a reverse index
 * of content or an access grant. Late registration catches a retained deletion. */
export function registerUnitLifecycleRecipient(path:string,input:{source:string;recipient:string}){
  if(!lifecycleFields(input,['source','recipient'])||![input.source,input.recipient].every(s=>typeof s==='string'&&/^m_[a-f0-9]{32}$/.test(s))||input.source===input.recipient)fail('lifecycle_recipient');
  return database(path,true,db=>{const state=retainedRoute(db,input.source);if(!state)fail('lifecycle_unknown');
    db.prepare('INSERT OR IGNORE INTO recipients VALUES(?,?)').run(input.source,input.recipient);queueConcern(db,state,input.recipient);return input;});
}
function reconcileAddress(db:DatabaseSync,n:UnitAddressNotice,current:UnitLifecycleState):UnitLifecycleState {
  const d=validateAddressNotice(n);
  // An address belongs to one active identity. A statement for an earlier
  // generation, or any statement after deletion, is stale evidence.
  if(isUnitDeletedRoute(current)||d.generation!==current.generation)fail('lifecycle_order');
  const a=verifyAddressNotice(n,lifecycleIdentity(current)),old=current.address;
  if(old&&old.sequence===a.sequence){if(old.endpoint!==a.endpoint)fail('lifecycle_conflict');return current;}
  if(old&&a.sequence<old.sequence)fail('lifecycle_order');
  db.prepare('INSERT INTO addresses VALUES(?,?) ON CONFLICT(memoir) DO UPDATE SET value=excluded.value').run(d.memoir,JSON.stringify(n.address));
  const next=addressed(current,a);db.prepare('UPDATE routes SET value=? WHERE memoir=?').run(JSON.stringify(next),d.memoir);return next;
}
/** Explicit delivery/import from a known contact. Terminal routing and each
 * registered editor concern commit together; funding and reachability are absent. */
export function reconcileUnitLifecycleRoutes(path:string,notices:UnitLifecycleNotice[]){
  if(!Array.isArray(notices)||!notices.length||notices.length>64||Buffer.byteLength(JSON.stringify(notices))>256*1024)fail('lifecycle_notice');
  for(const n of notices)validateLifecycleNotice(n);
  return database(path,true,db=>{
    const result:UnitLifecycleState[]=[];
    for(const n of notices){const memoir=validateLifecycleNotice(n).memoir,current=retainedRoute(db,memoir);if(!current)fail('lifecycle_unknown');
      if(isUnitAddressNotice(n)){result.push(reconcileAddress(db,n,current));continue;}
      const step=isUnitDeletionNotice(n)?validateDeletionNotice(n):validateMovementNotice(n);
      const prior=db.prepare('SELECT value FROM transitions WHERE memoir=? AND generation=?').get(memoir,step.generation);
      if(prior){if(!sameLifecycle(JSON.parse(String(prior.value)),n))fail('lifecycle_conflict');result.push(current);continue;}
      if(isUnitDeletedRoute(current)||!follows(lifecycleIdentity(current),n))fail('lifecycle_order');
      db.prepare('INSERT INTO transitions VALUES(?,?,?)').run(memoir,step.generation,JSON.stringify(n));
      // A move starts the successor at its signed initial address; deletion
      // keeps the last accepted address only as the terminal route's label.
      let next:UnitLifecycleState;
      if(isUnitDeletedRoute(step))next=addressed(step,current.address);
      else{db.prepare('DELETE FROM addresses WHERE memoir=?').run(memoir);next=step;}
      db.prepare('UPDATE routes SET value=? WHERE memoir=?').run(JSON.stringify(next),memoir);
      for(const row of db.prepare('SELECT recipient FROM recipients WHERE source=?').all(memoir))queueConcern(db,next,String(row.recipient));
      result.push(next);
    }return result;
  });
}
function checkedConcern(db:DatabaseSync,source:string,recipient:string):UnitLifecycleConcern {
  const row=db.prepare('SELECT value FROM concerns WHERE source=? AND recipient=?').get(source,recipient),state=retainedRoute(db,source);
  if(!row||!state||!isUnitDeletedRoute(state)||!db.prepare('SELECT 1 FROM recipients WHERE source=? AND recipient=?').get(source,recipient))fail('lifecycle_state');
  const value=JSON.parse(String(row.value));
  if(!sameLifecycle(value,{source,recipient,key:digest(JSON.stringify([recipient,source,state.notice])),notice:state.notice}))fail('lifecycle_state');return value;
}
/** The editor adapter is separate so MCP client imports never pull the
 * producer or engine message implementation into their deployment closure. */
export function pendingUnitLifecycleConcerns(path:string,recipient:string){
  return database(path,false,db=>{
    for(const row of db.prepare('SELECT source FROM recipients WHERE recipient=? ORDER BY source').all(recipient))if(!retainedRoute(db,String(row.source)))fail('lifecycle_state');
    return db.prepare('SELECT source FROM concerns WHERE recipient=? AND message IS NULL ORDER BY source').all(recipient).map(r=>checkedConcern(db,String(r.source),recipient));
  });
}
export function acknowledgeUnitLifecycleConcern(path:string,concern:UnitLifecycleConcern,message:string){
  if(typeof message!=='string'||!message)fail('lifecycle_state');
  return database(path,true,db=>{
    if(!sameLifecycle(checkedConcern(db,concern.source,concern.recipient),concern))fail('lifecycle_state');
    const prior=db.prepare('SELECT message FROM concerns WHERE source=? AND recipient=?').get(concern.source,concern.recipient);
    if(prior?.message!==null&&prior?.message!==message)fail('lifecycle_state');
    db.prepare('UPDATE concerns SET message=? WHERE source=? AND recipient=?').run(message,concern.source,concern.recipient);
  });
}
