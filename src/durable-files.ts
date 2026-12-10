/** The host selects runtime storage; retained runner paths are provenance only. */
import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fail} from './store.ts';

function stat(path:string){
  try{return lstatSync(path);}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return undefined;throw error;}
}
export function durableStorageDirectory(storageDir:string){
  if(typeof storageDir!=='string'||!storageDir.trim())fail('durable_file_path');
  const path=resolve(storageDir),entry=stat(path);
  if(entry&&(!entry.isDirectory()||entry.isSymbolicLink()))fail('durable_file_path');
  // The explicitly selected host root may have OS aliases in its ancestry
  // (such as macOS /var). Its own entry and all SQLite files must not be links.
  // As with the other private-file helpers, trusted-host pathname races are
  // outside this check; this is not filesystem or global writer fencing.
  return entry?realpathSync(path):path;
}
export function durableFile(storageDir:string,run:string){
  if(typeof run!=='string'||!/^[A-Za-z0-9_-]+$/.test(run))fail('durable_file_path');
  const file=join(durableStorageDirectory(storageDir),`${run}.sqlite`);
  for(const suffix of ['','-wal','-shm','-journal']){
    const entry=stat(file+suffix);
    if(entry&&(!entry.isFile()||entry.isSymbolicLink()||entry.nlink!==1))fail('durable_file_path');
  }
  return file;
}

/** Verify the original Pi session is settled at the failed generation. Only
 * the selected native unit supplies the path; a runner's old path is provenance. */
export function hasSettledModelError(directory:string,run:string){
  const file=durableFile(join(directory,'durable'),run);
  if(!existsSync(file))return false;
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    const last=db.prepare("SELECT status,request_id,json_extract(record,'$.reason') reason FROM submissions ORDER BY id DESC LIMIT 1").get();
    const request=last?.request_id&&JSON.parse(String(last.request_id));
    return typeof request==='string'&&request.startsWith(run+':')&&last?.status==='unanswered'&&last.reason==='model_error'&&
      !db.prepare("SELECT 1 FROM tasks WHERE status!='terminal' LIMIT 1").get()&&
      !db.prepare("SELECT 1 FROM submissions WHERE status IN ('queued','placed') LIMIT 1").get();
  }finally{db.close();}
}
