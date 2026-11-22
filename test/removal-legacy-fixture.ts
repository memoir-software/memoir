/** Synthetic obsolete client files over exact released rows, not an old trial producer. */
import {createHash} from 'node:crypto';
import {mkdtempSync,realpathSync,readFileSync,readdirSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {releasedLocalStorage} from './released-local-storage.ts';import {parseLegacyRetirement} from '../src/removal-legacy.ts';
export const none={processing:null,reading:null,authority:null};
export const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
export const save=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n',{mode:0o600});
export const hash=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
export function legacyFixture(_t?:unknown){
 const parent=realpathSync(mkdtempSync(join(tmpdir(),'memoir-raw-retirement-'))),root=join(parent,'source'),raw=releasedLocalStorage(root),clients=join(root,'clients');mkdirSync(clients,{mode:0o700});
 for(const [label,token]of [['first',raw.owner.token],['second',raw.siblingOwner.token]]){const dir=join(clients,label);mkdirSync(dir,{mode:0o700});save(join(dir,'personal-connection.json'),{endpoint:'http://127.0.0.1:14101/v1/memory',credential:token});save(join(dir,'memoirs.json'),{connections:{personal:'personal-connection.json'},startup:['personal']});}
 const declaration=()=>parseLegacyRetirement({format:'memoir-legacy-retirement-1',root,obsoleteCopies:true,packages:['first','second'].map(label=>({label,files:Object.fromEntries(readdirSync(join(clients,label)).map(n=>[n,hash(join(clients,label,n))]))}))});
 return {parent,root,database:raw.database,raw,declaration,secret:(label:string)=>label==='first'?raw.owner.token:raw.siblingOwner.token,name:'Fictional v0.3.25 orchard'};
}
