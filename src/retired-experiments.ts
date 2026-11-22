/** Unshipped foreign-required fixtures are not ordinary mutable stores.
 * Refuse them explicitly; no migration or deletion of retained evidence. */
import {fail,type Store} from './store.ts';
export const retiredExperimentKinds=new Set([
  'foreign-preparation-fixture','foreign-preparation-plan','foreign-preparation-delivery',
  'foreign-reading-challenge','foreign-reading-observation','reading-receipt',
  'reading-receipt-request','worker-reading-receipt-request','worker-preparation-arm','worker-preparation-flow',
]);
const unsupported=()=>fail('unsupported_experimental_state','This fictional store or transfer contains retired foreign-required reading state. Preserve it for inspection with its original source revision; it cannot be opened or transferred by this version.');
export function refuseRetiredExperimentRecords<T extends {kind:string}>(records:Iterable<T>,data:(record:T)=>any){
  for(const record of records)if(retiredExperimentKinds.has(record.kind)||
    record.kind==='worker-remote'&&Object.hasOwn(data(record),'pendingReceipt'))unsupported();
}
export function refuseRetiredExperimentStore(store:Store){
  // storage3 replaces string leaves only; object keys/presence stay inline.
  // This checks metadata existence, never an addressed string's contents.
  const kinds=[...retiredExperimentKinds];
  if(store.db.prepare(`SELECT 1 FROM records WHERE kind IN (${kinds.map(()=>'?').join(',')}) OR (kind='worker-remote' AND EXISTS (SELECT 1 FROM json_each(records.data) WHERE key='pendingReceipt')) LIMIT 1`).get(...kinds))unsupported();
}
