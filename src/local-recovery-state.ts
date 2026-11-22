/** Private read-only reviewed projections. No Engine initialization or providers. */
import {DatabaseSync} from 'node:sqlite';
import {existsSync,readFileSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {hostname} from 'node:os';
import {digest,fail,schemaVersion} from './store.ts';
import {databasePath,inspectLocalInstance} from './local-admin.ts';
import {privateDirectory,privateFile} from './private-files.ts';
import {storedRow} from './content.ts';

export function recoveryInstance(path:string){
  const directory=privateDirectory(path),status=inspectLocalInstance(directory);
  if(status.initialization!=='complete')fail('initialization_incomplete');
  return {directory,database:databasePath(directory)};
}
export function recoveryRead<T>(path:string,read:(db:DatabaseSync)=>T):T{
  const db=new DatabaseSync(path,{readOnly:true});
  try{requireRecoverySchema(db);db.exec('BEGIN');const result=read(db);db.exec('COMMIT');return result;}finally{db.close();}
}
export function requireRecoverySchema(db:DatabaseSync){
  if(db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value!==schemaVersion)fail('recovery_schema');
}
export function requireRecoveryWritable(db:DatabaseSync){
  requireRecoverySchema(db);
  if(db.prepare("SELECT value FROM config WHERE key IN ('restore-hold','integrity-halt')").get())fail('recovery_held');
}
export const eventHead=(db:DatabaseSync)=>db.prepare('SELECT coalesce(max(seq),0) AS seq FROM events').get()!.seq;
export function cessation(owner:any):string|null{
  if(!owner)return null;
  if(owner.host!==hostname()||!Number.isSafeInteger(owner.pid)||owner.pid<=0)return 'process_owner_unverifiable';
  try{process.kill(owner.pid,0);return 'process_still_alive';}
  catch(error){return (error as NodeJS.ErrnoException).code==='ESRCH'?null:'process_owner_unverifiable';}
}
export function readOwner(directory:string){
  const path=join(directory,'processing-owner.json');
  if(!existsSync(path))return null;
  privateFile(path);const stat=lstatSync(path),bytes=readFileSync(path,'utf8');
  let owner:any=null;try{owner=JSON.parse(bytes);}catch{/* Retain malformed bytes as evidence; never infer cessation. */}
  return {bytes,device:stat.dev,inode:stat.ino,owner};
}
export function ownerPlan(db:DatabaseSync,directory:string){
  const evidence=readOwner(directory),blockers:string[]=[];
  if(!evidence)blockers.push('ownership_absent');
  else if(!evidence.owner||typeof evidence.owner.token!=='string'||!evidence.owner.token||
    ![undefined,'processing','teaching-update','recovery'].includes(evidence.owner.operation)||typeof evidence.owner.started!=='string')blockers.push('ownership_malformed');
  else {const refusal=cessation(evidence.owner);if(refusal)blockers.push(refusal);}
  const updates=db.prepare("SELECT id,state,data,refs FROM records WHERE kind='teaching-update' ORDER BY rowid").all().map(r=>(storedRow(db,r)));
  const head=eventHead(db),review=digest(JSON.stringify({directory,evidence,updates,head}));
  return {boundary:'private-local-ownership-review',review,evidence,updates,eligible:!blockers.length,blockers,
    warning:'Verify cessation of the recorded process and all its workers; inspect update receipts and actual effects. PID absence is not that verification.'};
}
