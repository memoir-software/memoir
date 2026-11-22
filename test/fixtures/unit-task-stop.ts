/** Fresh native fixtures for reviewed stop; no retained root is reopened. */
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,realpathSync,readFileSync,writeFileSync,readdirSync,lstatSync,readlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createLocalUnit} from '../../src/unit-creation.ts';
import {openUnitEngine} from '../../src/unit-engine.ts';
import {HostState} from '../../src/host-state.ts';
import {row} from '../../src/store.ts';
import {DURABLE_FORMAT} from '../../src/durable-runner.ts';
import {worker} from '../helpers.ts';

export const key=()=>crypto.randomUUID();
export const endpoint='http://127.0.0.1:9/v1/commands';
export const write=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n',{mode:0o600});
export const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
export function bytes(root:string):unknown {
  return readdirSync(root).sort().map(name=>{
    const path=join(root,name),s=lstatSync(path);
    return s.isSymbolicLink()?{name,mode:s.mode,link:readlinkSync(path)}:s.isDirectory()?{name,mode:s.mode,children:bytes(path)}:
      {name,mode:s.mode,sha256:createHash('sha256').update(readFileSync(path)).digest('hex')};
  });
}
export function logical(directory:string){
  const db=new DatabaseSync(join(directory,'unit.sqlite'),{readOnly:true});
  try{
    const schema=db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name').all();
    const tables=Object.fromEntries(schema.filter(r=>r.type==='table').map(r=>{
      const name=String(r.name);return [name,db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'"').all().map(r=>JSON.stringify(r)).sort()];
    }));return {schema,tables};
  }finally{db.close();}
}
export function fixture(t:any,cliCreation=false){
  const root=realpathSync(mkdtempSync(join(process.env.MEMOIR_TASK_STOP_EVIDENCE_DIR??tmpdir(),'memoir-native-task-stop-'))),directory=join(root,'selected'),peer=join(root,'peer');
  const create=(path:string,name:string)=>{
    const request={name,account:'Fictional owner',endpoint};
    if(!cliCreation)return createLocalUnit(path,name,request);
    const input=join(root,name+'-request.json');write(input,request);
    const r=spawnSync(process.execPath,['src/local-admin.ts','unit-create',path,name,input],{encoding:'utf8',timeout:120_000});
    write(join(root,name+'-create-result.json'),{status:r.status,signal:r.signal,stdout:r.stdout,stderr:r.stderr});
    assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
  };
  const selected=create(directory,'selected'),other=create(peer,'peer');
  t.after(()=>{
    if(process.env.MEMOIR_TASK_STOP_EVIDENCE_DIR){write(join(root,'closed-bytes.json'),{state:'closed',warning:'Diagnostic evidence only. Further SQL needs a NEW COMPLETE verified disposable family copy.',files:bytes(root)});console.log('Retained native task-stop fixture: '+root);}
  });
  return {root,directory,peer,selected,other};
}
export type Fixture=ReturnType<typeof fixture>;
export function inspect<T>(directory:string,fn:(e:ReturnType<typeof openUnitEngine>)=>T):T{
  const e=openUnitEngine(directory);try{return fn(e);}finally{e.close();}
}
export function paused(f:Fixture){
  return inspect(f.directory,e=>{
    const host=new HostState(':memory:');
    try{
      e.attachResourceState(host);e.setResource('simulation',true);e.configureInternalExecution(f.selected.memoir,'simulation');e.fund(f.selected.memoir,100000,key());
      const w=worker(e,f.selected.memoir),run=row('runner',key(),f.selected.memoir,
        {task:w.task,session:w.session,durable:{format:DURABLE_FORMAT,file:'unused.sqlite'},calls:1,owner:null},e.store.get(w.task)!.actor,w.task,'paused');
      assert.equal(e.store.get(w.task)!.data.role,'report');
      e.store.put(run);return {...w,run:run.id};
    }finally{host.close();}
  });
}
export const args=(f:Fixture,task:string,review:string,operation=key())=>['task-stop-apply','--unit',f.directory,task,review,'Reviewed fictional cessation and effects.',operation,'--processes-stopped','--effects-reviewed','--stop-selected-task'];
