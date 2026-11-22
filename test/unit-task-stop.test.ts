import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {hostname} from 'node:os';
import {existsSync,renameSync,chmodSync,symlinkSync} from 'node:fs';
import {localRecovery} from '../src/local-recovery.ts';
import {releasedLocalStorage} from './released-local-storage.ts';
import {holdUnitForRestore,fenceUnitSource} from '../src/unit.ts';
import {ownLocalInstance} from '../src/local-ownership.ts';
import {row} from '../src/store.ts';
import {fixture,paused,args,inspect,logical,bytes,read,write,key} from './fixtures/unit-task-stop.ts';

test('native reviewed report stop preserves receipt semantics and peer bytes',async t=>{
  const f=fixture(t),w=paused(f),peer=bytes(f.peer);
  const funding=inspect(f.directory,e=>['budget','usage'].flatMap(kind=>e.store.list(kind)));
  const p:any=await localRecovery(['task-stop-preview','--unit',f.directory,w.task]);assert.equal(p.eligible,true);
  const input=args(f,w.task,p.review),r=await localRecovery(input),after=logical(f.directory);
  assert.deepEqual(await localRecovery(input),r);assert.deepEqual(logical(f.directory),after);
  await assert.rejects(()=>localRecovery(input.map((x,i)=>i===5?'Different reason':x)),{code:'operation_key_reused'});
  const state:any=await localRecovery(['inspect','--unit',f.directory,w.task]);assert.equal(state.task.state,'stopped');assert.equal(state.task.data.completion,null);
  inspect(f.directory,e=>{assert.equal(e.store.get(w.session)!.state,'ended');assert.equal(e.store.get(w.run)!.state,'stopped');assert.equal(e.store.get(w.task)!.data.reserved,undefined);assert.equal(e.store.list('task').length,1);assert.equal(e.store.list('task-stop').length,1);assert.equal(e.store.list('failure').length,0);});
  assert.deepEqual(inspect(f.directory,e=>['budget','usage'].flatMap(kind=>e.store.list(kind))),funding);
  assert.equal(existsSync(join(f.directory,'processing-owner.json')),false);assert.deepEqual(bytes(f.peer),peer);
  inspect(f.peer,e=>assert.equal(e.connectionAccess(read(f.other.connection).token).account,f.other.account));
});

test('a retained obsolete memory role cannot use native report stop or change its evidence',async t=>{
  const f=fixture(t),w=paused(f);
  inspect(f.directory,e=>{for(const id of [w.task,w.session]){const r=e.store.get(id)!;r.data.role='memory';e.store.put(r);}});
  const before=logical(f.directory),peer=bytes(f.peer);
  const p:any=await localRecovery(['task-stop-preview','--unit',f.directory,w.task]);
  assert.equal(p.eligible,false);assert.ok(p.blockers.includes('task_stop_scope'));
  await assert.rejects(()=>localRecovery(args(f,w.task,p.review)),{code:'task_stop_scope'});
  assert.deepEqual(logical(f.directory),before);assert.deepEqual(bytes(f.peer),peer);
});

test('native inspect and preview remain read-only under a writer reservation',async t=>{
  const f=fixture(t),w=paused(f),before=logical(f.directory),peer=bytes(f.peer),db=new DatabaseSync(join(f.directory,'unit.sqlite'));
  try{db.exec('BEGIN IMMEDIATE');assert.equal((await localRecovery(['task-stop-preview','--unit',f.directory,w.task]) as any).eligible,true);assert.equal((await localRecovery(['inspect','--unit',f.directory,w.task]) as any).task.id,w.task);db.exec('ROLLBACK');}finally{db.close();}
  assert.deepEqual(logical(f.directory),before);assert.deepEqual(bytes(f.peer),peer);assert.equal(existsSync(join(f.directory,'processing-owner.json')),false);
});

test('native stop keeps unrelated integrity and selected known processing holds',async t=>{
  const f=fixture(t),w=paused(f),incident=row('incident',key(),f.selected.memoir,{task:w.task,availability:'processing_paused',scope:'memoir',code:'connection_auth_failed'},'host',w.task,'active');
  inspect(f.directory,e=>{e.store.put(incident);e.store.db.prepare("INSERT INTO config VALUES('integrity-halt','Unrelated fictional halt')").run();});
  const p:any=await localRecovery(['task-stop-preview','--unit',f.directory,w.task]);assert.equal(p.eligible,true);await localRecovery(args(f,w.task,p.review));
  inspect(f.directory,e=>{assert.deepEqual(e.store.get(incident.id),incident);assert.equal(e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get()!.value,'Unrelated fictional halt');});
});

test('native shape, explicit unsupported actions, keys, review and local ownership refuse unchanged',async t=>{
  const f=fixture(t),w=paused(f),p:any=await localRecovery(['task-stop-preview','--unit',f.directory,w.task]),input=args(f,w.task,p.review),before=logical(f.directory),peer=bytes(f.peer);
  for(const action of ['continue-preview','continue','failure-preview','failure-settle','failure-replies-preview','failure-replies-apply','repair-preview','repair-apply','ownership-preview','ownership-clear'])await assert.rejects(()=>localRecovery([action,'--unit',f.directory,...input.slice(3)]),{code:'recovery_usage'});
  for(const flag of ['--processes-stopped','--effects-reviewed','--stop-selected-task'])await assert.rejects(()=>localRecovery(input.filter(x=>x!==flag)),{code:'recovery_usage'});
  for(const operation of ['processing','teaching-update','recovery'] as const){const release=ownLocalInstance(f.directory,operation);try{await assert.rejects(()=>localRecovery(input),{code:'processing_owned'});}finally{release();}}
  await assert.rejects(()=>localRecovery(['task-stop-preview','--unit',f.directory,'foreign-task']),{code:'recovery_record_unavailable'});
  assert.deepEqual(logical(f.directory),before);assert.deepEqual(bytes(f.peer),peer);
  inspect(f.directory,e=>e.event(f.selected.memoir,'host','private','unrelated','fixture-event',{}));const changed=logical(f.directory);
  await assert.rejects(()=>localRecovery(input),{code:'stale_task_stop_review'});assert.deepEqual(logical(f.directory),changed);
});

for(const [name,mutate,code] of [
  ['fault',(e:any,w:any)=>{const r=e.store.get(w.task);r.state='fault';e.store.put(r);},'task_stop_not_healthy'],
  ['child',(e:any,w:any)=>e.store.put(row('task',key(),e.store.get(w.task).memoir,{},'',w.task,'finished')),'task_stop_responsibility'],
  ['unknown-charge',(e:any,w:any)=>e.store.put(row('usage',key(),e.store.get(w.task).memoir,{},'',w.task,'unknown')),'task_stop_allocation_unsettled'],
  ['selected-incident',(e:any,w:any)=>e.store.put(row('incident',key(),e.store.get(w.task).memoir,{task:w.task,availability:'unavailable'},'host',w.task,'active')),'task_stop_incident'],
  ['live-owner',(e:any,w:any)=>{const r=e.store.get(w.run);r.data.owner={host:hostname(),pid:process.pid};e.store.put(r);},'runner_still_alive'],
  ['foreign-owner',(e:any,w:any)=>{const r=e.store.get(w.run);r.data.owner={host:'foreign',pid:123};e.store.put(r);},'runner_cessation_unverified']
] as const)test(`native ${name} keeps existing stop eligibility`,async t=>{
  const f=fixture(t),w=paused(f);inspect(f.directory,e=>mutate(e,w));const before=logical(f.directory),p:any=await localRecovery(['task-stop-preview','--unit',f.directory,w.task]);
  assert.equal(p.eligible,false);assert.ok(p.blockers.includes(code));await assert.rejects(()=>localRecovery(args(f,w.task,p.review)),{code});assert.deepEqual(logical(f.directory),before);
});

for(const bad of ['descriptor-missing','descriptor-mismatch','host-missing','raw-db','legacy','symlink','private-file','restore','host-restore','fenced'])test(`native ${bad} selection preserves the selected logical state and peer`,async t=>{
  const f=fixture(t),w=paused(f);let path=f.directory;
  if(bad==='descriptor-missing')renameSync(join(path,'unit.json'),join(path,'unit.json.held'));
  if(bad==='descriptor-mismatch'){const u=read(join(path,'unit.json'));write(join(path,'unit.json'),{...u,generation:2});}
  if(bad==='host-missing')renameSync(join(path,'host-placement.json'),join(path,'host-placement.json.held'));
  if(bad==='raw-db')path=join(path,'unit.sqlite');
  if(bad==='legacy'){path=join(f.root,'legacy');releasedLocalStorage(path);}
  if(bad==='symlink'){path=join(f.root,'linked');symlinkSync(f.directory,path);}
  if(bad==='private-file')chmodSync(join(path,'unit.json'),0o644);
  if(bad==='restore')inspect(path,e=>e.store.db.prepare("INSERT INTO config VALUES('restore-hold','Fictional held state')").run());
  if(bad==='host-restore')holdUnitForRestore(path,{memoir:f.selected.memoir,generation:1,operation:'fictional-restore',processesStopped:true});
  if(bad==='fenced')fenceUnitSource(path,{memoir:f.selected.memoir,generation:1,operation:'fictional-fence'});
  const before=logical(f.directory),peer=bytes(f.peer);
  if(['restore','host-restore','fenced'].includes(bad)){
    const p:any=await localRecovery(['task-stop-preview','--unit',path,w.task]);if(bad==='restore')assert.equal(p.restoreHeld,true);
    await assert.rejects(()=>localRecovery(args(f,w.task,p.review)),{code:bad==='restore'?'restore_held':'unit_fenced'});
  }else for(const action of ['inspect','task-stop-preview'])await assert.rejects(()=>localRecovery([action,'--unit',path,w.task]));
  assert.deepEqual(logical(f.directory),before);assert.deepEqual(bytes(f.peer),peer);assert.equal(existsSync(join(f.directory,'processing-owner.json')),false);
});
