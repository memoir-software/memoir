/** Private runtime state, never memoir records or transferable reading credit. */
import {readFileSync,mkdirSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {generateKeyPair,exportJWK,calculateJwkThumbprint,importJWK,type JWK} from 'jose';
import {stateContainerDirectory,privateDirectory,privateFile,writeNew,syncDirectory} from './private-files.ts';
import {digest,fail} from './store.ts';
import {publicSigningKey,type DelegatedAuthorization} from './delegated-read-auth.ts';

export interface WorkerReadHolder {key:JWK;thumbprint:string;authorization?:DelegatedAuthorization;authorizations?:Record<string,DelegatedAuthorization>;}
/** The processor owns its state container. Files are scoped to the
 * actual session and route, written before any corresponding durable request. */
export class WorkerReadHolders {
  private root:string;
  constructor(root:string){this.root=root;}
  private directory(){
    const root=stateContainerDirectory(this.root),dir=join(root,'worker-read-holders');
    try{mkdirSync(dir,{mode:0o700});syncDirectory(root);}catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;}
    return privateDirectory(dir);
  }
  private path(identity:string){return join(this.directory(),digest(identity)+'.json');}
  async load(identity:string,expected?:string):Promise<WorkerReadHolder>{
    const path=this.path(identity);let value:any;
    try{privateFile(path);value=JSON.parse(readFileSync(path,'utf8'));}
    catch(error){
      if((error as NodeJS.ErrnoException).code!=='ENOENT'||expected)fail('remote_worker_context_lost');
      const key=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
      value={key,thumbprint:await calculateJwkThumbprint(publicSigningKey(key),'sha256')};
      // No overwrite if another owner raced initial creation.
      writeNew(path,value);syncDirectory(this.directory());
    }
    try{
      if(!value||typeof value.key?.d!=='string'||!value.key.d||Object.keys(value).some(k=>!['key','thumbprint','authorization','authorizations'].includes(k))||
        value.authorizations!==undefined&&(!value.authorizations||typeof value.authorizations!=='object'||Array.isArray(value.authorizations)))throw Error();
      await importJWK(value.key,'ES256');
      const thumbprint=await calculateJwkThumbprint(publicSigningKey(value.key),'sha256');
      if(value.thumbprint!==thumbprint||expected&&thumbprint!==expected)throw Error();
    }catch{fail('remote_worker_context_lost');}
    return value;
  }
  save(identity:string,value:WorkerReadHolder){
    const path=this.path(identity);privateFile(path);
    const temp=path+'.'+randomUUID();writeNew(temp,value);
    renameSync(temp,path);syncDirectory(this.directory());
  }
}
