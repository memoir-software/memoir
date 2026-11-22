/** Private immutable-file and consistent SQLite snapshot primitives. */
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {chmodSync,closeSync,copyFileSync,fsyncSync,openSync,readSync} from 'node:fs';
import {dirname} from 'node:path';
import {privateFile,syncDirectory} from './private-files.ts';
export function fileDigest(path:string) {
  privateFile(path);const fd=openSync(path,'r'),hash=createHash('sha256'),buffer=Buffer.alloc(256*1024);
  try{let size;while((size=readSync(fd,buffer,0,buffer.length,null)))hash.update(buffer.subarray(0,size));return hash.digest('hex');}finally{closeSync(fd);}
}
export function syncFile(path:string){const fd=openSync(path,'r');try{fsyncSync(fd);}finally{closeSync(fd);}syncDirectory(dirname(path));}
export function copyPrivate(source:string,target:string){privateFile(source);copyFileSync(source,target,1);chmodSync(target,0o600);syncFile(target);}
export function snapshotDatabase(source:string,target:string) {
  privateFile(source);const db=new DatabaseSync(source,{readOnly:true});
  try{db.prepare('VACUUM INTO ?').run(target);}finally{db.close();}
  chmodSync(target,0o600);syncFile(target);
}
