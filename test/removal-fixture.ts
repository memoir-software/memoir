/** Raw legacy removal fixture. Exact released identities and credentials with
 * labelled synthetic sources/envelope; no operational four-memory Engine. */
import {mkdtempSync,realpathSync} from 'node:fs';import {tmpdir} from 'node:os';import {basename,join} from 'node:path';
import {releasedLocalStorage} from './released-local-storage.ts';
import {Store,row} from '../src/store.ts';import {backupDatabase} from '../src/local-update.ts';
export const selectedCanary='REMOVED_ONLY_KITE_'+ 'the amber lantern is fictional. '.repeat(70);
export const sharedCanary='DELIBERATE_COPY_OLIVE_'+ 'the violet river is fictional. '.repeat(70);
export async function makeRemovalFixture(){
 const parent=realpathSync(mkdtempSync(join(tmpdir(),'memoir-raw-removal-'))),directory=join(parent,'instance'),raw=releasedLocalStorage(directory),store=new Store(raw.database);
 const a={...raw.memoir,...raw.owner},b=raw.sibling,ba=raw.siblingOwner;
 const sourceIds={only:'raw-selected-only',common:'raw-selected-common',copied:'raw-deliberate-copy'};
 try{store.transaction(()=>{
  for(const [id,memoir,actor,content]of [[sourceIds.only,a.memoir,a.account,selectedCanary],[sourceIds.common,a.memoir,a.account,sharedCanary],[sourceIds.copied,b.memoir,ba.account,sharedCanary]]){
   store.put(row('source',id,memoir,{description:'Synthetic raw removal evidence',content,captured:raw.at,origin:'fictional'},actor));
   store.event(memoir,actor,'external',id,'source_admitted',{description:'Synthetic raw removal evidence',content},raw.at);
  }
 });}finally{store.close();}
 return {parent,directory,database:raw.database,a,b,ba,sourceIds,name:'Fictional v0.3.25 orchard',survivorName:'Fictional unrelated pottery'};
}
export function backUp(directory:string){return basename(backupDatabase(join(directory,'instance.sqlite'),join(directory,'backups'),3).file);}
