/** Private filesystem primitives shared by storage and administration.
 * Keep this layer free of command, engine and configuration dependencies. */
import {closeSync,fsyncSync,lstatSync,openSync,writeFileSync} from 'node:fs';
import {join,parse,resolve} from 'node:path';
import {fail} from './core-primitives.ts';

// Resolve lexical components before touching them, but never follow a symlink.
// Ancestors must already exist; only init's final directory may be absent.
export function checkedPath(path:string,missingLeaf=false){
  const absolute=resolve(path),root=parse(absolute).root;
  let part=root;
  for(const name of absolute.slice(root.length).split('/').filter(Boolean)){
    part=join(part,name);
    try{if(lstatSync(part).isSymbolicLink())fail('symlink_refused');}
    catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT'&&missingLeaf&&part===absolute)return absolute;throw error;}
  }
  return absolute;
}
export function privateFile(path:string){
  checkedPath(path);const stat=lstatSync(path);
  if(!stat.isFile()||(stat.mode&0o077)!==0)fail('private_file_required');
}
export function privateDirectory(path:string){
  const dir=checkedPath(path),stat=lstatSync(dir);
  if(!stat.isDirectory()||(stat.mode&0o077)!==0)fail('private_directory_required');
  return dir;
}
/** A container may expose child names, but only this operator may replace its
 * private children. As with privateDirectory, the filesystem is trusted against
 * pathname races; this check never repairs existing permissions. */
export function stateContainerDirectory(path:string){
  const dir=checkedPath(path),stat=lstatSync(dir);
  if(!stat.isDirectory()||(stat.mode&0o022)!==0||stat.uid!==process.getuid?.())fail('state_container_required');
  return dir;
}
export function writeNew(path:string,value:unknown){
  const fd=openSync(path,'wx',0o600);
  try{writeFileSync(fd,JSON.stringify(value,null,2)+'\n');fsyncSync(fd);}finally{closeSync(fd);}
}
export function syncDirectory(path:string){const fd=openSync(path,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
