/** Explicit supported file inventory. Never searches outside named roots. */
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {existsSync,openSync,readSync,closeSync,readdirSync,renameSync,unlinkSync,lstatSync,rmdirSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {validateLocalManifest} from './local-admin.ts';
import {privateFile,privateDirectory,stateContainerDirectory,writeNew,syncDirectory} from './private-files.ts';
import {loadMemoirAuthority,loadPrivateReadingConfiguration} from './delegated-config.ts';
import {readPrivateConfiguration} from './private-configuration.ts';
import {parseProcessingConfig} from './local-processing.ts';
import {fields} from './removal-shapes.ts';
import {digest,fail,type Store} from './store.ts';
import {completedCreation} from './legacy-creation-records.ts';
import {completedAccess} from './access-operation.ts';
import {inventoryLegacyRetirement,type LegacyRetirement} from './removal-legacy.ts';
export interface RemovalFilesOptions {processing?:string|null;reading?:string|null;authority?:string|null;retireLegacy?:LegacyRetirement;}
export interface FileAction {path:string;before:string;after:string|null;kind:'delete'|'manifest'|'connection'|'processing'|'reading'|'search'|'directory';}
// Preserve existing preview hashes without retaining a durable DB or search
// cache in RAM. Base64 groups carry across short reads, padding only at EOF.
function hash(path:string){
  const h=createHash('sha256'),buffer=Buffer.alloc(3*256*1024),fd=openSync(path,'r');let carry=0;
  try{for(;;){const n=readSync(fd,buffer,carry,buffer.length-carry,null);if(!n)break;
    const total=carry+n,end=total-total%3;h.update(buffer.subarray(0,end).toString('base64'));
    carry=total-end;buffer.copy(buffer,0,end,total);
  }if(carry)h.update(buffer.subarray(0,carry).toString('base64'));return h.digest('hex');
  }finally{closeSync(fd);}
}
const json=readPrivateConfiguration;
function transformed(path:string,kind:FileAction['kind'],unit:string[]){
  const v=json(path),selected=new Set(unit);
  if(kind==='manifest'){validateLocalManifest(v);return selected.has(v.memoir)?{...v,selection:null,authority:null}:v;}
  if(kind==='connection')return {database:'instance.sqlite',credential:null};
  if(kind==='processing')return {...v,ordinaryMemoirs:v.ordinaryMemoirs.filter((m:string)=>!selected.has(m))};
  if(kind==='search')return {...v,memoirs:v.memoirs.filter((m:string)=>!selected.has(m))};
  if(kind==='reading'){
    if(v.connections)v.connections=v.connections.filter((c:any)=>!selected.has(c.from)&&!selected.has(c.target));
    if(v.delegated)v.delegated.issuers=v.delegated.issuers.filter((i:any)=>!selected.has(loadMemoirAuthority(resolve(dirname(path),i.authority)).memoir));
    return v;
  }
  fail('removal_file_shape');
}
function sidecar(path:string,tables:Record<string,string[]>){
  for(const suffix of ['','-wal','-shm','-journal'])if(existsSync(path+suffix))privateFile(path+suffix);
  const db=new DatabaseSync(path,{readOnly:true});
  try{
    const stored=db.prepare("SELECT name,type FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND type IN ('table','view','trigger')").all();
    if(stored.some(r=>r.type!=='table')||stored.map(r=>String(r.name)).sort().join()!==Object.keys(tables).sort().join())fail('removal_sidecar_shape');
    for(const [table,columns] of Object.entries(tables))if(db.prepare(`PRAGMA table_info(${table})`).all().map(r=>`${r.name}:${r.type}`).join()!==columns.join())fail('removal_sidecar_shape');
    return db;
  }catch(error){db.close();throw error;}
}
export function inventoryRemovalFiles(directory:string,store:Store,unit:string[],options:RemovalFilesOptions){
  if(['processing','reading','authority'].some(k=>options[k as keyof RemovalFilesOptions]===undefined))fail('removal_configuration_declaration','Name the processing, reading and external authority files, or explicitly declare each absent.');
  for(const [key,name] of [['processing','processing.json'],['reading','reading.json']] as const)if(options[key]===null&&existsSync(join(directory,name)))fail('removal_configuration_omitted');
  const actions:FileAction[]=[],scope=new Set(unit),manifest=validateLocalManifest(json(join(directory,'admin.json')));
  const add=(path:string,kind:FileAction['kind'])=>{
    if(!existsSync(path))return;if(kind==='directory'){privateDirectory(path);actions.push({path,before:digest(JSON.stringify(readdirSync(path).sort())),after:null,kind});return;}privateFile(path);
    if(actions.some(a=>a.path===path))return;
    const before=hash(path),after=kind==='delete'?null:digest(Buffer.from(JSON.stringify(transformed(path,kind,unit),null,2)+'\n').toString('base64'));
    if(after!==before)actions.push({path,before,after,kind});
  };
  const sqliteFiles=(path:string)=>{for(const suffix of ['','-wal','-shm','-journal'])add(path+suffix,'delete');};
  // OAuth encrypted bundles predate scope metadata. Only an empty store is admitted.
  const oauth=join(directory,'oauth.sqlite');
  if(existsSync(oauth)){const db=sidecar(oauth,{meta:['key:TEXT','value:BLOB'],codes:['hash:TEXT','client:TEXT','redirect:TEXT','challenge:TEXT','sealed:BLOB','expires:INTEGER','grant_id:TEXT'],grants:['id:TEXT','client:TEXT','access:TEXT','access_expires:INTEGER','access_sealed:BLOB','refresh:TEXT','refresh_expires:INTEGER','refresh_sealed:BLOB','previous:TEXT','rotated:INTEGER','retry:BLOB']});try{
    if(Number(db.prepare('SELECT count(*) n FROM codes').get()!.n)||Number(db.prepare('SELECT count(*) n FROM grants').get()!.n))fail('removal_oauth_unsupported');
  }finally{db.close();}sqliteFiles(oauth);}
  const database=join(directory,'instance.sqlite'),cache=database+'.search.sqlite';
  if(existsSync(cache)){const db=sidecar(cache,{vectors:['key:TEXT','data:TEXT','used:INTEGER']});db.close();sqliteFiles(cache);}
  const search=database+'.search.json';
  if(existsSync(search)){const c=readPrivateConfiguration(search);
    if(c.provider==='openai'){if(!fields(c,['provider','model','apiKeyCommand','memoirs'],['revision'])||c.model!=='text-embedding-3-large'||!Array.isArray(c.apiKeyCommand)||!c.apiKeyCommand.every((x:any)=>typeof x==='string')||!Array.isArray(c.memoirs)||!c.memoirs.every((x:any)=>typeof x==='string'))fail('removal_search_configuration');add(search,'search');}
    else if(c.provider!=='local-jina-v2-small-en'||!fields(c,['provider','modelDirectory'],['maxTokens'])||typeof c.modelDirectory!=='string'||c.maxTokens!==undefined&&(!Number.isSafeInteger(c.maxTokens)||c.maxTokens<=0))fail('removal_search_configuration');
  }
  if(options.processing){
    const path=resolve(options.processing),c=parseProcessingConfig(readPrivateConfiguration(path));
    // Materialize the pre-removal default into the plan, never infer it after deletion.
    if(c.ordinaryMemoirs===undefined)fail('removal_processing_explicit_selection','Set ordinaryMemoirs explicitly in the named processing file before preview.');
    add(path,'processing');
    const root=stateContainerDirectory(resolve(dirname(path),c.privateStateRoot)),holders=join(root,'worker-read-holders');
    if(existsSync(holders)){
      privateDirectory(holders);const known=new Map<string,boolean>();
      for(const raw of store.db.prepare("SELECT * FROM records WHERE kind IN ('worker-remote','worker-reading-route')").iterate()){
        const r=store.record(raw);
        const key=r.kind==='worker-remote'?r.id:r.data.holderKey;
        if(typeof key!=='string')fail('removal_holder_shape');known.set(digest(key),scope.has(r.memoir));
      }
      for(const name of readdirSync(holders)){
        const match=/^([a-f0-9]{64})\.json(?:\.[a-f0-9-]{36})?$/.exec(name);
        if(!match||!known.has(match[1]))fail('removal_orphan_holder');
        privateFile(join(holders,name));
        if(known.get(match[1]))add(join(holders,name),'delete');
      }
    }
  } else if(store.db.prepare("SELECT 1 FROM records WHERE kind IN ('worker-remote','worker-reading-route') LIMIT 1").get())fail('removal_processing_configuration_required');
  const durable=join(directory,'durable');
  if(existsSync(durable)){
    privateDirectory(durable);const runs=store.db.prepare("SELECT memoir FROM records WHERE kind='runner' AND id=?");
    for(const name of readdirSync(durable)){
      const match=/^(.+)\.sqlite(?:-(?:wal|shm|journal))?$/.exec(name);
      const run=match&&runs.get(match[1]);if(!run)fail('removal_orphan_durable');
      if(scope.has(String(run!.memoir)))add(join(durable,name),'delete');
    }
  }
  if(options.reading){
    const path=resolve(options.reading);loadPrivateReadingConfiguration(path);const c=readPrivateConfiguration(path);
    // Inventory authority before deleting its last runtime reference.
    for(const i of c.delegated?.issuers??[]){const authority=resolve(dirname(path),i.authority);if(scope.has(loadMemoirAuthority(authority).memoir))add(authority,'delete');}
    add(path,'reading');
  }
  if(options.authority){loadMemoirAuthority(resolve(options.authority),unit[0]);add(resolve(options.authority),'delete');}
  if(manifest.authority){const path=join(directory,manifest.authority);loadMemoirAuthority(path,manifest.memoir);if(scope.has(manifest.memoir))add(path,'delete');}
  if(scope.has(manifest.memoir)){add(join(directory,'admin.json'),'manifest');add(join(directory,'connection.json'),'connection');}
  // Canonical delivered credentials and explicitly retired legacy copies have
  // different lifetimes. Neither classification revokes a surviving secret.
  for(const [folder,completed] of [['creations',completedCreation],['access',completedAccess]] as const){
    const container=join(directory,folder);if(!existsSync(container))continue;privateDirectory(container);
    for(const key of readdirSync(container)){
      const dir=privateDirectory(join(container,key)),owned=completed(dir,store);
      if(scope.has(owned.memoir)){
        for(const name of readdirSync(dir))add(join(dir,name),'delete');
        add(dir,'directory');
      }
    }
  }
  const clients=join(directory,'clients');
  const legacy=options.retireLegacy?inventoryLegacyRetirement(directory,store,options.retireLegacy):undefined;
  if(legacy){for(const path of legacy.files)add(path,'delete');for(const path of legacy.directories)add(path,'directory');}
  if(existsSync(clients)){
    privateDirectory(clients);
    for(const label of readdirSync(clients)){
      if(legacy?.labels.has(label))continue;
      const dir=privateDirectory(join(clients,label)),names=readdirSync(dir).sort();
      if(names.join()!==['memoirs.json','personal-connection.json'].sort().join())fail('removal_client_configuration');
      const path=join(dir,'personal-connection.json'),c=json(path),credential=typeof c.credential==='string'?store.get(digest(c.credential)):undefined;
      if(!credential)fail('removal_client_configuration');
      if(scope.has(credential.memoir)){add(path,'delete');add(join(dir,'memoirs.json'),'delete');add(dir,'directory');}
    }
  }
  // Reader/processor configuration elsewhere must be explicitly named by the operator.
  // Runtime secrets and independently retained copies are not found by disk search.
  return actions;
}
export function applyRemovalFiles(actions:FileAction[],unit:string[],beforeStep?:(action:FileAction)=>void){
  // Rewrite reading configuration before deleting the authority files it resolves.
  for(const a of [...actions].sort((a,b)=>(['delete','directory'].indexOf(a.kind)+1)-(['delete','directory'].indexOf(b.kind)+1))){
    if(!existsSync(a.path)){if(a.after===null)continue;fail('removal_file_missing');}
    if(a.kind==='directory'){privateDirectory(a.path);if(readdirSync(a.path).length)fail('removal_file_changed');beforeStep?.(a);rmdirSync(a.path);syncDirectory(dirname(a.path));continue;}
    privateFile(a.path);const current=hash(a.path);if(current===a.after)continue;if(current!==a.before)fail('removal_file_changed');
    beforeStep?.(a);
    if(a.kind==='delete')unlinkSync(a.path);
    else{const value=transformed(a.path,a.kind,unit),bytes=JSON.stringify(value,null,2)+'\n';
      if(digest(Buffer.from(bytes).toString('base64'))!==a.after)fail('removal_file_changed');
      const temp=a.path+'.removal-new';if(existsSync(temp)){privateFile(temp);if(hash(temp)!==a.after)fail('removal_file_changed');}else writeNew(temp,value);
      renameSync(temp,a.path);
    }
    syncDirectory(dirname(a.path));
  }
}
