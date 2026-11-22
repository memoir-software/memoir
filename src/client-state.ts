/** Private Memoir MCP client coordination, independent of any memoir database.
 * Claims serialize one context across local processes; no SQL lock spans I/O. */
import {DatabaseSync} from 'node:sqlite';
import {closeSync,mkdirSync,openSync,existsSync} from 'node:fs';
import {dirname} from 'node:path';
import {hostname} from 'node:os';
import {randomUUID} from 'node:crypto';
import {checkedPath,privateDirectory,privateFile} from './private-files.ts';
import {ownerMayRun} from './local-ownership.ts';

export class ClientStateError extends Error {}
const owners=new Set<string>();
interface Owner {id:string;pid:number;host:string;started:string;}
export interface ClientStateLease {
  value:any;
  save(value:unknown):void;
  release():void;
}
export class ClientStateStore {
  private db?:DatabaseSync;
  private owner:Owner={id:randomUUID(),pid:process.pid,host:hostname(),started:new Date().toISOString()};
  private path:string;private scope:string;
  constructor(path:string,scope:string){this.path=path;this.scope=scope;owners.add(this.owner.id);}
  private database(){
    if(this.db)return this.db;
    const directory=dirname(this.path);checkedPath(directory,true);
    try{mkdirSync(directory,{mode:0o700});}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}
    privateDirectory(directory);checkedPath(this.path,true);
    try{closeSync(openSync(this.path,'wx',0o600));}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}
    privateFile(this.path);
    for(const suffix of ['-wal','-shm','-journal'])if(existsSync(this.path+suffix))privateFile(this.path+suffix);
    const db=new DatabaseSync(this.path);
    try{
      db.exec('PRAGMA busy_timeout=5000');
      const version=Number(db.prepare('PRAGMA user_version').get()!.user_version);
      if(version!==0&&version!==1)throw Error('unsupported_client_state');
      db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
      db.exec('CREATE TABLE IF NOT EXISTS contexts (scope TEXT NOT NULL, context TEXT NOT NULL, value TEXT NOT NULL, owner TEXT, PRIMARY KEY(scope,context)); PRAGMA user_version=1');
      this.db=db;return db;
    }catch(e){db.close();throw e;}
  }
  /** Missing IDs never create reading state. A new ID is reserved before use. */
  claim(context:string,create=false):ClientStateLease|undefined {
    try{
      const db=this.database();db.exec('BEGIN IMMEDIATE');
      let value:any;
      try{
        const row=db.prepare('SELECT value,owner FROM contexts WHERE scope=? AND context=?').get(this.scope,context);
        if(create&&row){db.exec('ROLLBACK');return undefined;}
        if(!create&&!row){db.exec('ROLLBACK');return undefined;}
        if(row?.owner){
          const owner=JSON.parse(String(row.owner)) as Owner;
          if(!owner||typeof owner.id!=='string'||typeof owner.host!=='string'||!Number.isSafeInteger(owner.pid)||owner.pid<=0||typeof owner.started!=='string'||!Number.isFinite(Date.parse(owner.started)))throw Error('invalid_client_owner');
          const running=owner.pid===process.pid&&owner.host===hostname()?owners.has(owner.id):owner.host!==hostname()||ownerMayRun(owner);
          if(running)throw new ClientStateError('context_busy');
        }
        value=row?JSON.parse(String(row.value)):undefined;
        if(create)db.prepare('INSERT INTO contexts(scope,context,value,owner) VALUES(?,?,?,?)').run(this.scope,context,'null',JSON.stringify(this.owner));
        else db.prepare('UPDATE contexts SET owner=? WHERE scope=? AND context=?').run(JSON.stringify(this.owner),this.scope,context);
        db.exec('COMMIT');
      }catch(e){db.exec('ROLLBACK');throw e;}
      let released=false;
      return {value,save:(next:unknown)=>{
        try{
          if(released)throw Error('released_client_state');
          const changed=db.prepare('UPDATE contexts SET value=? WHERE scope=? AND context=? AND owner=?').run(JSON.stringify(next),this.scope,context,JSON.stringify(this.owner));
          if(changed.changes!==1)throw Error('client_state_ownership');
        }catch{throw new ClientStateError('context_state_unavailable');}
      },release:()=>{
        if(released)return;released=true;
        try{db.prepare('UPDATE contexts SET owner=NULL WHERE scope=? AND context=? AND owner=?').run(this.scope,context,JSON.stringify(this.owner));}
        catch{throw new ClientStateError('context_state_unavailable');}
      }};
    }catch(e){if(e instanceof ClientStateError)throw e;throw new ClientStateError('context_state_unavailable');}
  }
  close(){owners.delete(this.owner.id);this.db?.close();this.db=undefined;}
}
