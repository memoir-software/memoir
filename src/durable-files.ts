/** The host selects runtime storage; retained runner paths are provenance only. */
import {lstatSync,realpathSync} from 'node:fs';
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
