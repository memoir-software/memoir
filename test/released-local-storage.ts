/** Synthetic private host envelope around exact released rows. This is raw
 * storage input for backup/removal readers, never authentic host custody or
 * an operational Engine. No founding, credential or administration API runs. */
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Store,row} from '../src/store.ts';
import {restoreV0325Fixture,releaseFixture} from './v0325-fixture.ts';
import {loadSystem,systemCorpus} from '../src/system.ts';
export function releasedLocalStorage(directory:string,{currentTeaching=true}={}){
  mkdirSync(directory,{mode:0o700});const database=join(directory,'instance.sqlite'),original=restoreV0325Fixture(database);
  const info={...original.memoir,account:original.owner.account};
  const write=(name:string,value:unknown)=>writeFileSync(join(directory,name),JSON.stringify(value),{mode:0o600});
  write('admin.json',{format:'memoir-local-instance-1',state:'complete',database:'instance.sqlite',connection:'connection.json',...info,teaching:releaseFixture.teaching.fingerprint,created:original.at,timezone:'UTC'});
  write('initialization.json',{format:'memoir-local-instance-1',created:original.at,timezone:'UTC'});
  write('connection.json',{database:'instance.sqlite',credential:original.owner.token});
  if(currentTeaching){
    const store=new Store(database),corpus=systemCorpus(loadSystem());
    try{store.transaction(()=>{
      store.db.prepare("DELETE FROM history_order WHERE memoir='system'").run();store.db.prepare("DELETE FROM records WHERE memoir='system'").run();
      store.put(row('memoir','system','system',corpus.system));
      for(const p of corpus.pages){const page={...p,updated:original.at};store.put(row('page',p.id,'system',page));store.put(row('revision','raw-system-'+p.id,'system',{page,reason:'synthetic-current-teaching'},'',p.id));}
    });}finally{store.close();}
  }
  return {directory,database,...original,info,connection:join(directory,'connection.json')};
}
