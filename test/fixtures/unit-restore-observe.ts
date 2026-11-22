/** Test-only constructor witness, loaded before the actual private restore CLI. */
import {createRequire,syncBuiltinESMExports} from 'node:module';
import {appendFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
const sqlite=createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
const Native=sqlite.DatabaseSync;
const forbidden=JSON.parse(process.env.MEMOIR_RESTORE_DENY_DATABASES??'[]') as string[];
(sqlite as any).DatabaseSync=new Proxy(Native,{construct(target,args){
  const path=String(args[0]),selected=path===':memory:'?path:resolve(path);
  appendFileSync(process.env.MEMOIR_RESTORE_OPEN_LOG!,JSON.stringify({path:selected})+'\n',{mode:0o600});
  if(forbidden.some(root=>selected===root||selected.startsWith(root+sep)))throw Error('forbidden_restore_database_open');
  return Reflect.construct(target,args);
}});
syncBuiltinESMExports();
