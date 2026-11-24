/** Private logical deletion. This publishes terminal authority; it does not
 * erase content or replace the separately authorized physical cleanup procedure. */
import {DatabaseSync} from 'node:sqlite';
import {dirname,join} from 'node:path';
import {privateDirectory,privateFile} from './private-files.ts';
import {readPrivateConfiguration,validateSigningKey,publicSigningKey} from './private-configuration.ts';
import {validateUnit} from './unit-descriptor.ts';
import {canonicalUnitDirectory,requireUnitHostPlacement,readUnitHostDeletion,deleteUnitHostPlacement} from './unit-placement.ts';
import {ownLocalInstance} from './local-ownership.ts';
import {inventoryHandoverFiles} from './unit-handover-files.ts';
import {privateActivatedReservation} from './unit-handover.ts';
import {unitMovementNotice} from './unit-lifecycle.ts';
import {fail} from './store.ts';
import {validateLifecycleIdentity,validateMovementNotice,validateDeletionNotice,lifecycleIdentity,signLifecycle,sameLifecycle,lifecycleFields,type UnitDeletionNotice} from './unit-lifecycle-contract.ts';
export interface UnitDeletionInput {memoir:string;generation:number;operation:string;processesStopped:true;}
/** Explicit private export by known host and identity. No content/key/binding
 * file is opened, so offline recipients can reconcile after physical removal. */
export function unitDeletionNotice(root:string,selector:{memoir:string;generation:number}):UnitDeletionNotice {
  const retained=readUnitHostDeletion(root,selector);if(!retained)fail('lifecycle_unknown');
  const notice=retained.notice as UnitDeletionNotice;validateDeletionNotice(notice);return notice;
}
export function deleteUnitIdentity(directory:string,input:UnitDeletionInput):UnitDeletionNotice {
  if(!lifecycleFields(input,['memoir','generation','operation','processesStopped'])||input.processesStopped!==true)fail('deletion_inputs');
  directory=canonicalUnitDirectory(directory);
  // Exact completed replay uses only retained host authority, before opening any
  // unit artifact. A changed operation or selected directory never fits.
  const prior=readUnitHostDeletion(dirname(directory),input);
  if(prior){
    const notice=prior.notice as UnitDeletionNotice;validateDeletionNotice(notice);
    if(prior.placement.directory!==directory||prior.operation!==input.operation)fail('operation_key_reused');return notice;
  }
  privateDirectory(directory);const unit=validateUnit(readPrivateConfiguration(join(directory,'unit.json')));
  if(unit.memoir!==input.memoir||unit.generation!==input.generation)fail('unit_generation_mismatch');
  const release=ownLocalInstance(directory,'recovery');
  try{
    const state=requireUnitHostPlacement(directory,unit);
    const authority=readPrivateConfiguration(join(directory,'placement-authority.json'));validateSigningKey(authority.privateKey,true);
    if(authority.format!=='memoir-placement-authority-1'||authority.memoir!==unit.memoir||authority.generation!==unit.generation)fail('deletion_authority');
    const predecessor=validateLifecycleIdentity({memoir:unit.memoir,generation:unit.generation,publicKey:publicSigningKey(authority.privateKey),placement:state.placement.placement});
    const local=privateActivatedReservation(directory,unit);
    if(local&&!sameLifecycle(local.successor.publicKey,predecessor.publicKey))fail('deletion_authority');
    if(unit.generation>1&&!local&&!sameLifecycle(lifecycleIdentity(validateMovementNotice(unitMovementNotice(directory))),predecessor))fail('deletion_authority');
    privateFile(join(directory,'unit.sqlite'));const db=new DatabaseSync(join(directory,'unit.sqlite'));
    try{
      // Join the source writer boundary before the catalog's terminal commit.
      // All ordinary handles recheck host authority after this lock is released.
      db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
      requireUnitHostPlacement(directory,unit);inventoryHandoverFiles(directory,db,unit);
      const document={format:'memoir-deletion-2' as const,memoir:unit.memoir,operation:input.operation,predecessor};
      const notice:UnitDeletionNotice={deletion:{document,signature:signLifecycle(document,authority.privateKey)}};validateDeletionNotice(notice);
      deleteUnitHostPlacement(directory,unit,input.operation,notice);db.exec('COMMIT');return notice;
    }catch(error){if(db.isTransaction)db.exec('ROLLBACK');throw error;}finally{db.close();}
  }finally{release();}
}
