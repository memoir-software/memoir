import {ruleDocument} from '../src/editorial-rule-document.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {copyFileSync,cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,statSync,writeFileSync} from 'node:fs';
import {hostname,tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalUnit} from '../src/unit-creation.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {fenceUnitSource,holdUnitForRestore} from '../src/unit.ts';
import {updateUnit} from '../src/local-update.ts';
import {digest,id,row} from '../src/store.ts';
import {inventoryHandoverFiles} from '../src/unit-handover-files.ts';
import {fixtureTeaching,prepare,worker,markdown,source} from './helpers.ts';
const key=()=>crypto.randomUUID();
const old=fixtureTeaching.map(p=>({...p,body:p.body+(p.name==='external'?' Earlier fictional release.':'')}));
function fixture(){
 const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-unit-update-')),directory=join(root,'workshop');
 const created=createLocalUnit(directory,'workshop',{name:'Workshop',account:'Owner',endpoint:'http://127.0.0.1:8199/v1/commands'},{systemPages:old});
 const connection=JSON.parse(readFileSync(created.connection!,'utf8')),e=openUnitEngine(directory);return {root,directory,created,connection,e,unit:e.store.unit!};
}
function rows(directory:string){const e=openUnitEngine(directory,{readOnly:true});try{return e.store.db.prepare('SELECT * FROM records ORDER BY id').all();}finally{e.close();}}
const target={teaching:fixtureTeaching};

test('unit update preserves local protected records, outside context and unsent input, with a consistent private old-corpus backup',()=>{
 const f=fixture(),{e,unit}=f;e.fund(unit.memoir,10000,key());
 const context=key(),s=e.contexts.open(f.connection.token,context);prepare(e,s.token,s.entry);prepare(e,s.token,unit.ordinary.root);
 const original=source(e,s.token,'Fictional retained source','Workshop closes at 17:00.');
 e.admitSource(unit.editor.scope,f.created.account!,'Private editor evidence','PRIVATE editor reasoning remains private.');
 e.unsent.add(s.token,unit.memoir,{kind:'report',text:'Unsent fictional input.',pages:[]},key());
 const w=worker(e,unit.memoir,undefined,'report');prepare(e,w.token,unit.ordinary.root);e.prepareEdit(w.token,unit.ordinary.root);
 e.sourceRead(w.token,original);
 const body='The fictional workshop keeps its operating hours with the guidance used by volunteers preparing the shared rooms. The retained notice records the closing time; it does not establish permission to enter after closing or describe a schedule for another location. Volunteers should distinguish that notice from later observations and keep the original available when explaining a change. This index introduces the local record so a new reader can find the practical detail without treating a software update as a change to the workshop’s arrangements.';
 e.draft(w.token,unit.ordinary.root,markdown('Index',body+'\n\nThe workshop closes at 17:00.[^hours]\n\n[^hours]: '+original),key());const reviewed=e.review(w.token,'Fictional update','Retain useful local memory.',[original],key());e.publish(w.token,reviewed.token,key());e.tasks.finish(w.token,'success','Saved.',key());
 const fixtureEdit1=fixtureEditor(e,e.session(s.token).memoir,'Set fictional current editorial policy.',[],key());
 const policyTask=fixtureEdit1.task!,policy=e.tasks.start(policyTask,key(),key());
 prepare(e,policy.token,policy.entry);for(const page of policy.required)prepare(e,policy.token,page);prepare(e,policy.token,unit.ordinary.root);
 e.sourceRead(policy.token,original);
 const checks={original:'Inspected the retained workshop notice.',preservation:'Keep the hours and their source unchanged.',connections:'Keep the local index and private editor evidence separate.'};
 e.tasks.scratchpad(policy.token,'Clarify how future writers preserve the workshop hours and source.',key());
 e.reorganizationCheck(policy.token,checks,key());e.reorganizationProtect(policy.token,[unit.ordinary.root],false,key());e.prepareEdit(policy.token,unit.ordinary.root);
 e.draft(policy.token,unit.ordinary.root,ruleDocument({thisPage:'',everythingBelow:'Explain the fictional workshop hours clearly.'}),key(),'editorial-rules');
 const policyReview=e.review(policy.token,'Fictional policy','Authorized policy only.',[],key());assert.ok(policyReview.reviewers?.length);
 assert.throws(()=>e.publish(policy.token,policyReview.token,key()),{code:'independent_review_required'});
 for(const task of policyReview.reviewers!){
  const reviewer=e.tasks.start(task,key(),key());prepare(e,reviewer.token,reviewer.entry);for(const page of reviewer.required)prepare(e,reviewer.token,page);
  const packet=e.reviewStage(reviewer.token);for(const retainedSource of packet.sources??[])e.sourceRead(reviewer.token,retainedSource.id);
  const read=(version:'old'|'proposed',page:string)=>{const result=e.reviewPage(reviewer.token,version,page);if(result.status==='withheld'){for(const missing of result.missing!)read(version,missing.id);assert.equal(e.reviewPage(reviewer.token,version,page).status,'delivered');}};
  for(const version of ['old','proposed'] as const)for(const page of packet[version])read(version,page.id);
  e.reviewVerdict(reviewer.token,policyReview.token,true,checks,key());e.tasks.finish(reviewer.token,'success','Checked the retained hours and editorial rule.',key());
 }
 e.publish(policy.token,policyReview.token,key());for(const task of policyReview.reviewers!)e.tasks.inspectResult(policy.token,task);e.tasks.finish(policy.token,'success','Policy saved.',key());
 assert.equal(e.store.list('publication',{parent:w.task}).length,1);assert.equal(e.store.list('publication',{parent:policyTask}).length,1);
 assert.equal(e.store.list('freeze',{state:'active'}).length,0);
 const ordinary=e.createCredential(unit.memoir,'Reader'),revoked=e.createCredential(unit.memoir,'Revoked');e.revokeCredential(revoked.credential);
 // A committed value present only in WAL must appear in the backup snapshot.
 e.store.db.exec("PRAGMA wal_autocheckpoint=0; INSERT INTO config VALUES('fictional-wal-only','kept')");
 const before=e.store.db.prepare("SELECT * FROM records WHERE memoir<>'system' ORDER BY id").all(),oldSystem=e.store.get('system')!.data,oldHistory=e.store.db.prepare("SELECT * FROM history_order WHERE memoir='system' ORDER BY seq").all();e.close();
 const result=updateUnit(f.directory,target);assert.equal(result.state,'updated');assert.deepEqual(result.changedPages,['sys_external']);
 assert.equal(statSync(result.backup.file).mode&0o777,0o600);assert.equal(statSync(join(f.directory,'backups')).mode&0o777,0o700);
 const backupBytes=readFileSync(result.backup.file);assert.equal(fileHash(backupBytes),result.backup.sha256);
 // Never SQLite-open the retained backup itself: verify a disposable copy.
 const disposable=join(f.root,'disposable-backup.sqlite');copyFileSync(result.backup.file,disposable);assert.equal(fileHash(readFileSync(disposable)),result.backup.sha256);const copy=new DatabaseSync(disposable,{readOnly:true});try{
  assert.equal(copy.prepare("SELECT value FROM config WHERE key='fictional-wal-only'").get()!.value,'kept');
  assert.equal(JSON.parse(String(copy.prepare("SELECT data FROM records WHERE id='system'").get()!.data)).fingerprint,oldSystem.fingerprint);
  assert.deepEqual(copy.prepare("SELECT * FROM records WHERE memoir<>'system' ORDER BY id").all(),before);
  assert.equal(copy.prepare('PRAGMA integrity_check').get()!.integrity_check,'ok');
 }finally{copy.close();}
 const after=openUnitEngine(f.directory);try{
  assert.deepEqual(after.store.db.prepare("SELECT * FROM records WHERE memoir<>'system' ORDER BY id").all(),before);
  assert.equal(after.store.get('system')!.data.fingerprint,digest(JSON.stringify(fixtureTeaching)));
  assert.deepEqual(after.store.db.prepare("SELECT * FROM history_order WHERE memoir='system' ORDER BY seq LIMIT ?").all(oldHistory.length),oldHistory);
  const receipt=after.store.list('unit-teaching-update')[0];assert.equal(receipt.memoir,'system');assert.equal(receipt.data.backup.sha256,result.backup.sha256);
  assert.equal('file' in receipt.data.backup,false);for(const name of ['failedTasks','faultedTasks','stoppedTasks','staleOwnerCleared'])assert.equal(name in receipt.data,false);
  const r=after.contexts.open(ordinary.token,key());prepare(after,r.token,r.entry);assert.equal(after.read(r.token,unit.ordinary.root).status,'delivered');assert.throws(()=>after.read(r.token,unit.editor.root),{code:'unavailable'});
  assert.throws(()=>after.contexts.open(revoked.token,key()),{code:'unavailable'});
  assert.equal(after.contexts.open(f.connection.token,context).session,s.session);
 }finally{after.close();}
 const historyCount=rows(f.directory).filter(r=>r.memoir==='system'&&r.kind==='revision').length;
 const again=updateUnit(f.directory,target);assert.deepEqual(again.changedPages,[]);assert.deepEqual(again.failedTasks,[]);
 assert.equal(rows(f.directory).filter(r=>r.memoir==='system'&&r.kind==='revision').length,historyCount);
});
function fileHash(bytes:Buffer){return createHash('sha256').update(bytes).digest('hex');}

test('unit corpus administration leaves old history, events and receipts immutable, and scopes always close after rollback',()=>{
 const f=fixture();f.e.close();updateUnit(f.directory,target);const e=openUnitEngine(f.directory);try{
  const revision=e.store.list('revision',{memoir:'system'})[0],receipt=e.store.list('unit-teaching-update')[0];
  for(const record of [revision,receipt])assert.throws(()=>e.store.updateCorpus(()=>e.store.db.prepare("UPDATE records SET state='changed' WHERE id=?").run(record.id)),/unit_system_immutable/);
  assert.throws(()=>e.store.updateCorpus(()=>e.store.db.exec("UPDATE history_order SET reason='forged' WHERE memoir='system'")),/unit_system_immutable/);
  assert.throws(()=>e.store.updateCorpus(()=>e.store.db.exec("DELETE FROM events WHERE memoir='system'")),/unit_system_immutable/);
  for(const scope of ['system',f.unit.memoir])for(const controlled of [false,true]){
   const replace=()=>{
    assert.throws(()=>e.store.db.prepare(`INSERT OR REPLACE INTO events SELECT seq,?,actor,audience,subject,type,at,data,refs FROM events WHERE memoir='system' LIMIT 1`).run(scope),/unit_system_immutable/);
    assert.throws(()=>e.store.db.prepare(`INSERT OR REPLACE INTO history_order SELECT seq,revision,?,page,reason FROM history_order WHERE memoir='system' LIMIT 1`).run(scope),/unit_system_immutable/);
   };
   if(controlled)e.store.updateCorpus(replace);else replace();
  }
  // SQLite REPLACE also deletes conflicts reached through UPDATE. Protect
  // target identities, even when both the old and new row name ordinary scope.
  const ordinaryEvent=e.store.db.prepare('SELECT seq FROM events WHERE memoir=? LIMIT 1').get(f.unit.memoir)!,systemEvent=e.store.db.prepare("SELECT seq FROM events WHERE memoir='system' LIMIT 1").get()!;
  const ordinaryHistory=e.store.db.prepare('SELECT * FROM history_order WHERE memoir=? LIMIT 1').get(f.unit.memoir)!,systemHistory=e.store.db.prepare("SELECT * FROM history_order WHERE memoir='system' LIMIT 1").get()!;
  e.store.put(row('source','fictional-collision-source',f.unit.memoir,{sentinel:'preserved source'}));
  const targets=[e.store.get('sys_index')!,revision,receipt];
  // A degraded retained immutable row still deserves collision protection.
  for(const kind of ['review-snapshot','review-snapshot-page','companion-revision']){
   const r=row(kind,`fictional-${kind}`,f.unit.memoir,{sentinel:'retained immutable evidence'});e.store.put(r);targets.push(r);
  }
  for(const controlled of [false,true]){
   const collide=()=>{
    assert.throws(()=>e.store.db.prepare('UPDATE OR REPLACE events SET seq=? WHERE seq=?').run(systemEvent.seq,ordinaryEvent.seq),/unit_system_immutable/);
    assert.throws(()=>e.store.db.prepare('UPDATE OR REPLACE history_order SET seq=? WHERE seq=?').run(systemHistory.seq,ordinaryHistory.seq),/unit_system_immutable/);
    assert.throws(()=>e.store.db.prepare('UPDATE OR REPLACE history_order SET revision=? WHERE seq=?').run(systemHistory.revision,ordinaryHistory.seq),/unit_system_immutable/);
    for(const target of targets){
     assert.throws(()=>e.store.db.prepare("UPDATE OR REPLACE records SET id=? WHERE id='fictional-collision-source'").run(target.id),/unit_evidence_immutable/);
     assert.deepEqual(e.store.get(target.id),target);
    }
   };
   if(controlled)e.store.updateCorpus(collide);else collide();
  }
  assert.equal(e.store.db.prepare('SELECT seq FROM events WHERE seq=?').get(systemEvent.seq)!.seq,systemEvent.seq);
  assert.deepEqual(e.store.db.prepare('SELECT * FROM history_order WHERE seq=?').get(systemHistory.seq),systemHistory);
  e.store.db.prepare("UPDATE events SET type=type WHERE seq=?").run(ordinaryEvent.seq);
  e.store.db.prepare("UPDATE history_order SET reason=reason WHERE seq=?").run(ordinaryHistory.seq);
  const before=e.store.get('system')!.data;
  assert.throws(()=>e.store.updateCorpus(()=>{e.store.db.exec("UPDATE records SET state='changed' WHERE id='system'");throw Error('fictional scope rollback');}),/fictional scope rollback/);
  assert.equal(e.store.get('system')!.state,'active');assert.deepEqual(e.store.get('system')!.data,before);
  assert.throws(()=>e.store.db.exec("UPDATE records SET state='changed' WHERE id='system'"),/unit_system_immutable/);
  assert.throws(()=>e.store.put(row('unit-teaching-update',id('update'),f.unit.memoir,{})),/unit_ownership/);
  e.store.put(row('source','fictional-ordinary',f.unit.memoir,{}));assert.throws(()=>e.store.db.exec("UPDATE records SET kind='unit-teaching-update' WHERE id='fictional-ordinary'"),/unit_ownership/);
 }finally{e.close();}
});

test('late unit receipt failure rolls back teaching and task settlement while retaining the completed backup',()=>{
 const f=fixture(),e=f.e;e.fund(f.unit.memoir,10000,key());const w=worker(e,f.unit.memoir),t=e.store.get(w.task)!;
 e.store.put({id:'run_fictional',kind:'runner',memoir:t.memoir,actor:t.actor,parent:w.task,state:'paused',data:{task:w.task,owner:null}});
 e.store.db.exec("CREATE TRIGGER reject_unit_receipt BEFORE INSERT ON records WHEN NEW.kind='unit-teaching-update' BEGIN SELECT RAISE(ABORT,'fictional late unit refusal'); END");
 const before=e.store.db.prepare('SELECT * FROM records ORDER BY id').all();e.close();
 assert.throws(()=>updateUnit(f.directory,target),/fictional late unit refusal/);assert.deepEqual(rows(f.directory),before);
 assert.equal(readdirSync(join(f.directory,'backups')).filter(n=>n.endsWith('.sqlite')).length,1);assert.equal(existsSync(join(f.directory,'processing-owner.json')),false);
 const repaired=openUnitEngine(f.directory);repaired.store.db.exec('DROP TRIGGER reject_unit_receipt');repaired.close();
 assert.deepEqual(updateUnit(f.directory,target).failedTasks,[w.task]);
});

for(const held of ['restore-hold','integrity-halt','development-pause','incident','paused-incident','emergency'])test(`unit update preserves ${held} before backup or writable construction`,()=>{
 const f=fixture(),e=f.e;
 if(held==='emergency')writeFileSync(join(f.directory,'memoir-unavailable.json'),'fictional halt',{mode:0o600});
 else if(held.endsWith('incident'))e.store.put(row('incident',id('incident'),f.unit.memoir,{availability:held==='paused-incident'?'processing_paused':'unavailable',scope:'memoir',at:e.now()}));
 else e.store.db.prepare('INSERT INTO config VALUES(?,?)').run(held,'{}');
 const before=e.store.db.prepare('SELECT * FROM records ORDER BY id').all();e.close();assert.throws(()=>updateUnit(f.directory,target));
 const db=new DatabaseSync(join(f.directory,'unit.sqlite'),{readOnly:true});try{assert.deepEqual(db.prepare('SELECT * FROM records ORDER BY id').all(),before);}finally{db.close();}
 assert.equal(existsSync(join(f.directory,'backups')),false);
});

for(const retained of [{token:'x',host:hostname(),pid:'bad',started:'bad'},{token:'x',host:hostname(),pid:process.pid,started:new Date().toISOString()},
 {token:'x',host:'another-host',pid:999999,started:'2026-01-01T00:00:00Z'},{token:'',host:hostname(),pid:999999,started:'2026-01-01T00:00:00Z'},
 {token:'x',host:hostname(),pid:999999,started:'bad'},{token:'x',host:hostname(),pid:999999,started:'2026-01-01T00:00:00Z',operation:'unknown'}])test(`unit update retains restrictive owner ${JSON.stringify(retained)}`,()=>{
 const f=fixture();f.e.close();const owner=join(f.directory,'processing-owner.json'),bytes=JSON.stringify(retained);writeFileSync(owner,bytes,{mode:0o600});
 const before=rows(f.directory);assert.throws(()=>updateUnit(f.directory,target));assert.equal(readFileSync(owner,'utf8'),bytes);assert.deepEqual(rows(f.directory),before);assert.equal(existsSync(join(f.directory,'backups')),false);
});

test('unit update refuses copied or host-held placement and keeps a corrupt sibling untouched',()=>{
 const f=fixture();f.e.close();const sibling=join(f.root,'sibling');mkdirSync(sibling,{mode:0o700});writeFileSync(join(sibling,'unit.sqlite'),'corrupt sibling',{mode:0o600});
 const before=readFileSync(join(sibling,'unit.sqlite'));const copied=join(f.root,'copied');cpSync(f.directory,copied,{recursive:true});assert.throws(()=>updateUnit(copied,target));assert.equal(existsSync(join(copied,'instance.sqlite')),false);
 updateUnit(f.directory,target);assert.deepEqual(readFileSync(join(sibling,'unit.sqlite')),before);
 fenceUnitSource(f.directory,{memoir:f.unit.memoir,generation:1,operation:'fictional-fence'});assert.throws(()=>updateUnit(f.directory,target));assert.deepEqual(readFileSync(join(sibling,'unit.sqlite')),before);
 const g=fixture();g.e.close();holdUnitForRestore(g.directory,{memoir:g.unit.memoir,generation:1,operation:'fictional-restore',processesStopped:true});assert.throws(()=>updateUnit(g.directory,target));
});

test('routine unit backups are retained source-only artifacts for later handover inventory',()=>{
 const f=fixture();f.e.close();const result=updateUnit(f.directory,target),e=openUnitEngine(f.directory);try{
  const inventory=inventoryHandoverFiles(f.directory,e.store.db,f.unit);assert.equal(inventory.files.some(p=>p.startsWith('backups/')),false);assert.equal(inventory.databases.some(p=>p.startsWith('backups/')),false);
  assert.equal(existsSync(result.backup.file),true);writeFileSync(join(f.directory,'backups','unexpected'),'retain investigation',{mode:0o600});assert.throws(()=>inventoryHandoverFiles(f.directory,e.store.db,f.unit),{code:'handover_artifact_unsupported'});
 }finally{e.close();}
});


test('unit teaching retire, revive and retire again only replaces the current pointer and preserves old revisions',()=>{
 const f=fixture();f.e.close();const expanded=[...fixtureTeaching,{name:'fictional-extra',title:'Fictional release note',body:'A temporary fictional system page.',parent:'index'}];
 updateUnit(f.directory,{teaching:expanded});updateUnit(f.directory,target);
 const first=openUnitEngine(f.directory,{readOnly:true});const before=first.store.list('revision',{memoir:'system'}),retirement=first.store.get('retirement:sys_fictional-extra')!;first.close();
 updateUnit(f.directory,{teaching:expanded});updateUnit(f.directory,target);
 const after=openUnitEngine(f.directory,{readOnly:true});try{
  for(const old of before)assert.deepEqual(after.store.get(old.id),old);
  assert.equal(after.store.get('sys_fictional-extra')!.state,'retired');
  assert.notEqual(after.store.get(retirement.id)!.data.publication,retirement.data.publication);
  assert.equal(after.store.list('revision',{memoir:'system'}).filter(r=>r.parent==='sys_fictional-extra'&&r.data.retired===true).length,2);
 }finally{after.close();}
});
