/** Independent acceptance: real released rows, not current Engine legacy layout. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {convertLegacyUnit} from '../src/legacy-unit-conversion.ts';
import {createUnitEngine,openUnitEngine,unitHostDirectory} from '../src/unit.ts';
import {loadSystem} from '../src/system.ts';
import {contentRevision} from '../src/pages.ts';
import {storedRow} from '../src/content.ts';
import {digest,type RecordRow} from '../src/store.ts';
import {prepare,reviewSequentially,worker,workshopMarkdown} from './helpers.ts';
import {reviewedReleasedMemory} from './released-storage.ts';
import {restoreV0325Fixture,releaseFixture,releasedCommit} from './v0325-fixture.ts';

const hash=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
function fixture(){
  const parent=realpathSync(mkdtempSync(join(tmpdir(),'memoir-v0325-conversion-'))),snapshot=join(parent,'source.sqlite');
  const source=restoreV0325Fixture(snapshot),directory=join(parent,'converted');
  const mapping=reviewedReleasedMemory(source);
  mapping.companions=[{page:source.memoir.index,rules:{thisPage:'Preserve supported knowledge and uncertainty.',everythingBelow:''}}];
  return {...source,parent,snapshot,directory,mapping};
}
function convert(f:ReturnType<typeof fixture>,options:Parameters<typeof convertLegacyUnit>[5]={}){
  const before=readFileSync(f.snapshot);
  return convertLegacyUnit(f.snapshot,hash(before),f.directory,'convert',f.mapping,options);
}
function records(db:DatabaseSync,scope:string){return db.prepare('SELECT * FROM records WHERE memoir=? ORDER BY id').all(scope).map(r=>storedRow<RecordRow>(db,r));}
function owner(directory:string){return JSON.parse(readFileSync(join(directory,'connection.json'),'utf8')).token as string;}
function noPlacement(f:ReturnType<typeof fixture>){
  assert.equal(existsSync(f.directory),false);assert.equal(existsSync(f.directory+'.creation'),false);
  assert.equal(existsSync(unitHostDirectory(f.directory)),false);
}

test('fixture restores immutable v0.3.25 producer rows with released teaching and no sessions',()=>{
  const f=fixture(),db=new DatabaseSync(f.snapshot,{readOnly:true});
  try{
    assert.equal(releaseFixture.producer.commit,releasedCommit);
    assert.equal(releaseFixture.producer.driverDigest,digest(readFileSync(new URL('./fixtures/v0325-producer.mjs',import.meta.url),'utf8')));
    assert.equal(JSON.parse(String(db.prepare("SELECT data FROM records WHERE id='system'").get()!.data)).fingerprint,releaseFixture.teaching.fingerprint);
    assert.notEqual(releaseFixture.teaching.fingerprint,digest(JSON.stringify(loadSystem())));
    assert.equal(db.prepare("SELECT count(*) AS n FROM records WHERE kind IN ('session','task')").get()!.n,0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM records WHERE kind='page' AND memoir='system'").get()!.n,64);
    assert.equal(db.prepare("SELECT count(*) AS n FROM records WHERE kind='memoir' AND json_extract(data,'$.kind')='ordinary'").get()!.n,2);
  }finally{db.close();}
});

test('released import requires explicit guidance disposition before placement',()=>{
  const f=fixture(),before=readFileSync(f.snapshot),mapping={...f.mapping,guidanceDisposition:''};
  assert.throws(()=>convertLegacyUnit(f.snapshot,hash(before),f.directory,'convert',mapping),
    {code:'legacy_unit_profile',message:'A reviewed memory import, guidance disposition and new owner are required.'});
  noPlacement(f);assert.deepEqual(readFileSync(f.snapshot),before);
});

test('released conversion leaves original teaching in the protected source and installs the selected current corpus',()=>{
  const f=fixture(),before=readFileSync(f.snapshot),r=convert(f),e=r.engine,source=new DatabaseSync(f.snapshot,{readOnly:true});
  try{
    const current=loadSystem(),fingerprint=digest(JSON.stringify(current));
    assert.deepEqual(r.conversion.teaching,{mode:'fresh',targetFingerprint:fingerprint});
    assert.notEqual(fingerprint,releaseFixture.teaching.fingerprint);
    assert.equal(e.store.get('system')!.data.fingerprint,fingerprint);
    assert.equal(e.store.list('page',{memoir:'system'}).length,current.length);
    for(const p of current){const installed=e.store.get('sys_'+p.name)!.data;assert.equal(installed.body,p.body);assert.equal(installed.title,p.title);assert.equal(installed.name,p.name);}
    const oldHistory=source.prepare("SELECT * FROM history_order WHERE memoir='system' ORDER BY seq").all();
    for(const old of oldHistory)assert.equal(e.store.get(String(old.revision)),undefined);
    const provenance=JSON.parse(String(e.store.db.prepare("SELECT value FROM config WHERE key='legacy-conversion-provenance'").get()!.value));
    assert.equal(provenance.format,'memoir-memory-import-provenance-1');
    assert.deepEqual(provenance.summary,r.conversion);
    assert.equal(provenance.teachingOriginals,undefined);
    assert.throws(()=>e.store.db.prepare("UPDATE config SET value='{}' WHERE key='legacy-conversion-provenance'").run(),/unit_conversion_immutable/);
    assert.ok(r.conversion.limitations.includes('old-fixed-teaching-and-host-client-state-not-imported'));
    for(const scope of [f.memoir.memoir,f.memoir.manager]){
      for(const original of records(source,scope).filter(r=>['page','revision','retirement'].includes(r.kind)))assert.deepEqual(e.store.get(original.id),original);
      assert.deepEqual(e.store.db.prepare('SELECT * FROM history_order WHERE memoir=? ORDER BY seq').all(scope),source.prepare('SELECT * FROM history_order WHERE memoir=? ORDER BY seq').all(scope));
    }
    assert.deepEqual(r.unit.archivalScopes,[]);
    assert.equal(e.connectionAccess(owner(f.directory)).permission,'owner');
    for(const token of [f.owner.token,f.replacement.token,f.member.token,f.revoked.token,f.siblingOwner.token])assert.throws(()=>e.connectionAccess(token),{code:'unavailable'});
    assert.equal(e.store.get('budget:'+f.memoir.memoir)!.data.balance,0);
    assert.equal(e.store.get(f.sibling.memoir),undefined);assert.equal(e.store.get(f.sibling.index),undefined);
    const reader=e.createCredential(f.memoir.memoir,'Fresh fictional reader');
    const fresh=e.contexts.open(reader.token,'fresh-v04-context');prepare(e,fresh.token,fresh.entry);
    assert.equal(e.read(fresh.token,f.memoir.index).status,'delivered');
    assert.deepEqual(e.archiveCommand(fresh.token,undefined,undefined,'archives',{}).archives,[]);
    assert.throws(()=>e.read(fresh.token,r.unit.editor.root),{code:'unavailable'});
  }finally{e.close();source.close();}
  assert.deepEqual(readFileSync(f.snapshot),before);
  const reopened=openUnitEngine(f.directory);reopened.close();
});

test('obsolete teaching transition fields cannot change current reviewed import options',()=>{
  const f=fixture(),before=readFileSync(f.snapshot);
  const mapping={...f.mapping,teaching:{rule:'retain-and-rebuild-v1',sourceFingerprint:releaseFixture.teaching.fingerprint,targetFingerprint:digest(JSON.stringify(loadSystem()))}};
  assert.throws(()=>convertLegacyUnit(f.snapshot,hash(before),f.directory,'convert',mapping),
    {code:'legacy_unit_profile',message:'A reviewed memory import, guidance disposition and new owner are required.'});
  noPlacement(f);assert.deepEqual(readFileSync(f.snapshot),before);
});

for(const part of ['body','name','requires','links','readers','views','fingerprint'] as const)test(`released teaching ${part} contributes to the omitted input digest without changing installed memory or teaching`,()=>{
  const f=fixture(),controlHost=join(f.parent,'control');
  mkdirSync(controlHost,{mode:0o700});
  const control=convert({...f,directory:join(controlHost,'unit')});
  control.engine.close();
  const db=new DatabaseSync(f.snapshot);
  try{
    if(['readers','views','fingerprint'].includes(part)){
      const row=storedRow<RecordRow>(db,db.prepare("SELECT * FROM records WHERE id='system'").get()!);
      if(part==='fingerprint')row.data.fingerprint='0'.repeat(64);
      else row.data[part]={...row.data[part],sys_external:part==='readers'?['manager']:[{readers:['external'],replace:'fictional',with:'replacement'}]};
      db.prepare('UPDATE records SET data=?,refs=NULL WHERE id=?').run(JSON.stringify(row.data),row.id);
    }else{
      const raw=db.prepare("SELECT * FROM records WHERE id='sys_external'").get()!,p=storedRow<RecordRow>(db,raw).data;
      if(part==='body')p.body+='\nFictional tampered release teaching.';
      if(part==='name')p.name='changed-external';if(part==='requires')p.requires=[];if(part==='links')p.links=[{target:'sys_index',door:true}];
      p.revision=contentRevision(p);db.prepare('UPDATE records SET data=?,refs=NULL WHERE id=?').run(JSON.stringify(p),'sys_external');
      const rev=storedRow<RecordRow>(db,db.prepare("SELECT * FROM records WHERE kind='revision' AND parent='sys_external'").get()!);rev.data.page=p;
      db.prepare('UPDATE records SET data=?,refs=NULL WHERE id=?').run(JSON.stringify(rev.data),rev.id);
    }
  }finally{db.close();}
  const before=readFileSync(f.snapshot),result=convert(f);
  try{
    assert.notEqual(result.conversion.sourceSnapshotSha256,control.conversion.sourceSnapshotSha256);
    assert.notEqual(result.conversion.omissionDigest,control.conversion.omissionDigest);
    assert.equal(result.conversion.coverageDigest,control.conversion.coverageDigest);
    assert.deepEqual(result.conversion.teaching,control.conversion.teaching);
    assert.deepEqual(result.conversion.omitted,control.conversion.omitted);
  }finally{result.engine.close();}
  assert.deepEqual(readFileSync(f.snapshot),before);
});

for(const stage of ['prepared','data-committed','committed','activation-committed'] as const)test(`released memory import resumes after ${stage} with fresh authority`,()=>{
  const f=fixture(),before=readFileSync(f.snapshot);
  assert.throws(()=>convert(f,{at:point=>{if(point===stage)throw Error('fictional transition interruption');}}),/fictional transition interruption/);
  const r=convert(f);
  try{
    assert.equal(r.engine.connectionAccess(owner(f.directory)).permission,'owner');
    assert.throws(()=>r.engine.connectionAccess(f.owner.token),{code:'unavailable'});
    assert.equal(r.engine.store.get('budget:'+f.memoir.memoir)!.data.balance,0);
    assert.equal(r.engine.store.get('system')!.data.fingerprint,r.conversion.teaching.targetFingerprint);
  }finally{r.engine.close();}
  assert.deepEqual(readFileSync(f.snapshot),before);
});

test('replaying released conversion preserves later publication, funds and revoked native secrets',()=>{
  const f=fixture(),before=readFileSync(f.snapshot),r=convert(f),e=r.engine;let laterToken:string,member:string,revoked:string,published:string;
  try{
    e.fund(f.memoir.memoir,100000,'post-conversion-funds');
    const credential=e.createCredential(f.memoir.memoir,'New fictional member');member=credential.credential;revoked=credential.token;
    laterToken=e.replaceCredentialSecret(member,null).token;
    const w=worker(e,f.memoir.memoir);prepare(e,w.token,f.memoir.index);e.prepareEdit(w.token,f.memoir.index);
    e.draft(w.token,f.memoir.index,workshopMarkdown('Index','This fictional orchard retains a later authorized change.'),'later-draft');
    const review=e.review(w.token,'Later revision','Preserve a change made after conversion.',[],'later-review');
    const v=e.tasks.start(review.reviewers![0],'later-reviewer-context','later-reviewer-start');
    prepare(e,v.token,v.entry);for(const page of v.required)prepare(e,v.token,page);
    const packet=e.reviewStage(v.token);
    assert.equal(packet.reviewScope,'rules');
    for(const version of ['old','proposed'] as const)for(const page of packet[version])reviewSequentially(e,v.token,version,page.id);
    e.reviewVerdict(v.token,review.token,true,{original:'Read the retained policy.',preservation:'The later statement preserves uncertainty.',connections:'The existing index path is unchanged.'},'later-verdict');
    e.tasks.finish(v.token,'success','Checked compliance with the imported rule.','later-reviewer-finish');
    e.publish(w.token,review.token,'later-publication');
    e.tasks.inspectResult(w.token,review.reviewers![0]);
    e.tasks.finish(w.token,'success','Saved later work.','later-finish');published=e.store.get(f.memoir.index)!.data.revision;
  }finally{e.close();}
  const replay=convert(f);
  try{
    assert.equal(replay.engine.store.get(f.memoir.index)!.data.revision,published!);
    assert.equal(replay.engine.connectionAccess(laterToken!).account,member!);
    assert.throws(()=>replay.engine.connectionAccess(revoked!),{code:'unavailable'});
    assert.throws(()=>replay.engine.connectionAccess(f.replacement.token),{code:'unavailable'});
    assert.equal(replay.engine.store.get('budget:'+f.memoir.memoir)!.data.balance,100000);
  }finally{replay.engine.close();}
  assert.deepEqual(readFileSync(f.snapshot),before);
});

test('released conversion leaves an unrelated hosted candidate unit exact',()=>{
  const f=fixture(),sibling=createUnitEngine(join(f.parent,'existing'),'Existing fictional sibling','existing'),before=sibling.engine.store.db.prepare('SELECT * FROM records ORDER BY id').all();
  try{const converted=convert(f);converted.engine.close();assert.deepEqual(sibling.engine.store.db.prepare('SELECT * FROM records ORDER BY id').all(),before);}finally{sibling.engine.close();}
});
