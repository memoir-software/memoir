/** Files shared by the private creation/access commands, under instance ownership. */
import {existsSync,mkdirSync,readdirSync,readFileSync,renameSync,unlinkSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {privateDirectory,privateFile,writeNew,syncDirectory} from './private-files.ts';
import {fail} from './store.ts';
import {parsePrivateConfiguration} from './private-configuration.ts';
export const deliveryBytes=(value:unknown)=>JSON.stringify(value,null,2)+'\n';
export const sameDelivery=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export const deliveryKey=(key:string)=>typeof key==='string'&&/^[a-z][a-z0-9_-]{0,63}$/.test(key)&&!['system','all'].includes(key);
export function deliveryText(path:string){privateFile(path);return readFileSync(path,'utf8');}
export function deliveryDirectory(path:string){
  if(!existsSync(path)){mkdirSync(path,{mode:0o700});syncDirectory(dirname(path));}
  return privateDirectory(path);
}
/** Only the operation's temporary write may be replaced; final bytes are checked by its caller. */
export function publishDelivery(path:string,value:unknown,suffix='.new'){
  const temporary=path+suffix;
  if(existsSync(temporary)){privateFile(temporary);unlinkSync(temporary);}
  writeNew(temporary,value);renameSync(temporary,path);syncDirectory(dirname(path));
}
/** A new private mutation cannot abandon an earlier unfinished delivery. */
export function requireCompletedDeliveries(root:string,except?:{kind:'creations'|'access';key:string}){
  for(const kind of ['creations','access'] as const){
    const container=join(root,kind);if(!existsSync(container))continue;privateDirectory(container);
    for(const key of readdirSync(container)){
      if(except?.kind===kind&&except.key===key)continue;
      const directory=privateDirectory(join(container,key));
      if(!existsSync(join(directory,'complete.json')))fail('administration_pending','Finish the pending creation or access operation with its original key before another change.');
      privateFile(join(directory,'complete.json'));
    }
  }
}

/** One read-only view for original private directories and captured deliveries.
 * Callers supply a complete file set; validators never publish or clean it. */
export interface DeliveryFiles {readonly names:readonly string[];text(name:string):string;}
export function privateDeliveryFiles(directory:string):DeliveryFiles {
  privateDirectory(directory);const names=readdirSync(directory);
  for(const name of names)privateFile(join(directory,name));
  return {names,text:(name:string)=>deliveryText(join(directory,name))};
}
export function checkDeliveryFiles(files:DeliveryFiles,kind:'access'|'creation'){
  const allowed=['request.json','prepared.json','connection.json','complete.json'].flatMap(n=>[n,n+'.new']);
  if(new Set(files.names).size!==files.names.length||files.names.some(n=>!allowed.includes(n)))fail(kind+'_unknown_file');
}
export function deliveryJson(files:DeliveryFiles,name:string){return parsePrivateConfiguration(files.text(name));}
