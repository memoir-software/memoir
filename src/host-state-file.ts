/** Explicit private host-state admission. Never adopt an existing unmarked
 * Store: its constructor can initialize schema before discovering old content. */
import {DatabaseSync} from 'node:sqlite';
import {closeSync,existsSync,openSync} from 'node:fs';
import {dirname,join,parse} from 'node:path';
import {HostState,hostRecordKinds} from './host-state.ts';
import {checkedPath,privateDirectory,privateFile,syncDirectory} from './private-files.ts';
import {fail,row,schemaVersion} from './store.ts';

const marker='memoir-host-private-1';
function hostPath(filename:string){
  const path=checkedPath(filename,true);privateDirectory(dirname(path));
  // Host authority must not travel in any unit's portable directory. Inspect
  // ancestor markers only; no sibling content database is opened.
  for(let parent=dirname(path);;parent=dirname(parent)){
    if(existsSync(join(parent,'unit.json')))fail('host_state_inside_unit');
    if(parent===parse(parent).root)break;
  }
  for(const suffix of ['-wal','-shm','-journal'])if(existsSync(path+suffix)){
    privateFile(path+suffix);if(!existsSync(path))fail('host_state_incomplete');
  }
  return path;
}
function admitted(db:DatabaseSync){
  if(db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value!==schemaVersion||
    db.prepare("SELECT value FROM config WHERE key='host-private-format'").get()?.value!==marker||
    db.prepare("SELECT 1 FROM config WHERE key IN ('unit-descriptor','unit-placement') LIMIT 1").get()||
    db.prepare(`SELECT 1 FROM records WHERE memoir<>'' OR kind NOT IN (${hostRecordKinds.map(()=>'?').join(',')}) LIMIT 1`).get(...hostRecordKinds))fail('host_state_invalid');
}
export function openHostStateFile(filename:string,options:{create?:boolean}={}){
  const path=hostPath(filename),fresh=!existsSync(path);
  if(fresh&&!options.create)fail('host_state_missing');
  if(!fresh){
    privateFile(path);
    // Read-only admission precedes the schema-writing Store constructor. An
    // empty, legacy, catalog or unit file is preserved rather than upgraded.
    const probe=new DatabaseSync(path,{readOnly:true});
    try{admitted(probe);}catch{fail('host_state_invalid');}finally{probe.close();}
  }else{const fd=openSync(path,'wx',0o600);closeSync(fd);}
  const previousMask=process.umask(0o077);let host:HostState|undefined;
  try{
    host=new HostState(path);
    if(fresh){
      host.db.prepare("INSERT INTO config VALUES('host-private-format',?)").run(marker);
      for(const action of ['INSERT','UPDATE','DELETE'])host.db.exec(`CREATE TRIGGER host_private_format_${action} BEFORE ${action} ON config
        WHEN ${action==='INSERT'?"NEW.key='host-private-format'":action==='DELETE'?"OLD.key='host-private-format'":"OLD.key='host-private-format' OR NEW.key='host-private-format'"}
        BEGIN SELECT RAISE(ABORT,'host_private_format_immutable'); END;`);
      syncDirectory(dirname(path));
    }else admitted(host.db);
    return host;
  }catch(error){host?.close();throw error;}finally{process.umask(previousMask);}
}
/** Same operator switch as Engine.setResource, without opening a memoir. */
export function setHostResource(filename:string,resource:string,available:boolean){
  if(!/^[A-Za-z][A-Za-z0-9_.:-]{0,99}$/.test(resource))fail('invalid_resource');
  const host=openHostStateFile(filename,{create:true});
  try{
    host.transaction(()=>{
      const prior=host.get(resource);if(prior&&prior.kind!=='resource')fail('resource_identifier_in_use');
      host.put(row('resource',resource,'',{...prior?.data,available}));
    });
    return {resource,available};
  }finally{host.close();}
}
