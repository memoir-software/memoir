import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {fail} from './store.ts';
import {unitOwnership,parseUnitPlacement} from './unit-descriptor.ts';
import {readUnitDescriptor as descriptor} from './unit-engine.ts';
import {holdUnitHostPlacement} from './unit-placement.ts';

/** Private host administration only. Stable identity, expected generation and
 * operation bind one local hold. No move, successor activation or release API. */
export function fenceUnitSource(directory:string,input:{memoir:string;generation:number;operation:string}) {
  if(!/^m_[a-f0-9]{32}$/.test(input.memoir)||!Number.isSafeInteger(input.generation)||input.generation<1||
    typeof input.operation!=='string'||!input.operation.trim())fail('unit_fence_inputs');
  const selected=descriptor(directory);
  if(selected.memoir!==input.memoir)fail('unit_identity_mismatch');
  if(!existsSync(join(directory,'unit.sqlite')))fail('unit_database_missing');
  const db=new DatabaseSync(join(directory,'unit.sqlite'));
  try{
    db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; BEGIN IMMEDIATE');
    const raw=db.prepare("SELECT value FROM config WHERE key='unit-descriptor'").get();
    if(!raw||JSON.stringify(unitOwnership(JSON.parse(String(raw.value))))!==JSON.stringify(unitOwnership(selected)))fail('unit_descriptor_mismatch');
    const current=db.prepare("SELECT value FROM config WHERE key='unit-placement'").get();
    if(!current)fail('unit_placement_missing','This unit has no placement authority. Preserve it for explicit conversion.');
    const placement=parseUnitPlacement(current.value,input.memoir);
    if(selected.generation!==placement.generation)fail('unit_generation_mismatch');
    if(placement.operation===input.operation&&placement.generation!==input.generation)fail('operation_key_reused');
    if(placement.generation!==input.generation)fail('unit_generation_mismatch');
    if(placement.lifecycle==='fenced'){
      if(placement.operation!==input.operation)fail('unit_already_fenced');
      holdUnitHostPlacement(directory,selected,'fenced',input.operation);
      db.exec('COMMIT');return placement;
    }
    const result={memoir:input.memoir,generation:input.generation,lifecycle:'fenced' as const,operation:input.operation};
    holdUnitHostPlacement(directory,selected,'fenced',input.operation);
    db.function('unit_placement_change',(before,after)=>String(before)===String(current.value)&&String(after)===JSON.stringify(result)?1:0);
    db.function('unit_host_admitted',()=>0);
    db.prepare("UPDATE config SET value=? WHERE key='unit-placement'").run(JSON.stringify(result));
    db.exec('COMMIT');return result;
  }catch(error){if(db.isTransaction)db.exec('ROLLBACK');throw error;}finally{db.close();}
}
