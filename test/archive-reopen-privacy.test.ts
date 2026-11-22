import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {releasedStorage} from './released-storage.ts';
import {fixtureTeaching} from './fixture-teaching.ts';
import {row,digest,type RecordRow} from '../src/store.ts';
import {storedRow} from '../src/content.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {archiveInput,archiveDigest,requireArchiveSeals,type UnitArchiveSeed,type UnitArchiveInput} from '../src/archive-storage.ts';
import {unitOwnership,type UnitDescriptor} from '../src/unit-descriptor.ts';

const canary='FICTIONAL_PREVIOUSLY_ACCEPTED_EDITOR_SNAPSHOT';
const foreign='m_'+'7'.repeat(32);

function fixture(inline:boolean){
  const old=releasedStorage(),{store,m}=old;
  let seed:UnitArchiveSeed;
  try{
    const scope=m.guidance;
    seed={memoir:m.memoir,ordinaryRoot:m.index,editorScope:m.manager,editorRoot:store.get(m.manager)!.data.index,archives:[{
      scope,root:store.get(scope)!.data.index,kind:'guidance',
      records:store.db.prepare('SELECT * FROM records WHERE memoir=? ORDER BY rowid').all(scope).map(r=>storedRow(store.db,r)),
      history:store.db.prepare('SELECT seq,revision,memoir,page,reason FROM history_order WHERE memoir=? ORDER BY seq').all(scope) as any,
      events:store.db.prepare('SELECT * FROM events WHERE memoir=? ORDER BY seq').all(scope).map(r=>storedRow(store.db,r)) as any,
    }]};
  }finally{store.close();}
  const archive=seed.archives[0],page={...archive.records.find(r=>r.id===archive.root)!.data,memoir:foreign,body:canary};
  // Synthetic retained public lineage, not a new native worker execution.
  archive.records.push(row('task','t_reopen_public',archive.scope,{role:'report'},'a_reopen','','finished'),
    row('session','c_reopen_public',archive.scope,{memoir:archive.scope,task:'t_reopen_public',role:'report'},'a_reopen','t_reopen_public','finished'));
  const snapshots=snapshotRows(archive,seed.editorScope,page,inline);
  archive.records.push(row('review','review_reopen',archive.scope,{session:'c_reopen_public',snapshots},'c_reopen_public','','reviewed'));
  const directory=join(old.dir,'reopen-unit'),installed=createUnitEngine(directory,'Fictional archive reopen','reopen',{archiveSeed:seed,systemPages:fixtureTeaching});
  const reader=installed.engine.createCredential(installed.unit.memoir,'Ordinary reopened reader','ordinary');
  installed.engine.close();
  return {directory,unit:installed.unit,archive,reader};
}

function snapshotRows(archive:UnitArchiveInput,creator:string,page:any,inline:boolean){
  if(inline)return {old:[page],proposed:[page]};
  const hash=digest(JSON.stringify(page)),hashes=[hash],snapshot='review-snapshot:'+digest(JSON.stringify(hashes));
  // First creator can be private while retained payload is foreign public.
  archive.records.push(row('review-snapshot',snapshot,creator,{pages:hashes},'','','retained'),
    row('review-snapshot-page','review-snapshot-page:'+hash,creator,page,'',page.id,'retained'));
  const ref={format:'review-snapshot-1',snapshot,count:1};return {old:ref,proposed:ref};
}

function guards(db:DatabaseSync){return db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name IN ('config','archive_records','archive_seals') ORDER BY name").all() as {name:string;sql:string}[];}
function retained(directory:string,unit:UnitDescriptor){
  const db=new DatabaseSync(join(directory,'unit.sqlite'),{readOnly:true});
  try{return {input:archiveInput(db,unit.archivalScopes[0]),seals:db.prepare('SELECT * FROM archive_seals ORDER BY archive').all(),
    ownership:db.prepare("SELECT value FROM config WHERE key='unit-descriptor'").get(),guards:guards(db)};}finally{db.close();}
}

/** Explicit offline historical fixture construction. Production validation is
 * never replaced. Restore the exact schema and matching content seal before
 * testing ordinary open; an old vulnerable installation admitted this shape.
 * Creation receipts are not replayed or claimed to be a complete old backup. */
function previouslyAcceptedPrivate(f:ReturnType<typeof fixture>,inline:boolean){
  const changed=structuredClone(f.archive),review=changed.records.find(r=>r.id==='review_reopen')!;
  const original=inline?review.data.snapshots.old[0]:changed.records.find(r=>r.kind==='review-snapshot-page')!.data;
  const page={...original,memoir:f.unit.editor.scope};
  changed.records=changed.records.filter(r=>!['review-snapshot','review-snapshot-page'].includes(r.kind));
  review.data.snapshots=snapshotRows(changed,changed.scope,page,inline);
  const unit=structuredClone(f.unit);unit.archivalScopes[0].digest=archiveDigest(changed);
  const db=new DatabaseSync(join(f.directory,'unit.sqlite'));
  try{
    const schema=guards(db);db.exec('BEGIN');
    for(const trigger of schema)db.exec(`DROP TRIGGER "${trigger.name.replaceAll('"','""')}"`);
    db.prepare('DELETE FROM archive_records WHERE archive=?').run(changed.scope);
    changed.records.forEach((r,i)=>db.prepare('INSERT INTO archive_records VALUES(?,?,?,?,?,?,?,?,?,?)').run(changed.scope,r.id,r.kind,r.memoir,r.actor,r.parent,r.state,JSON.stringify(r.data),null,i));
    db.prepare('UPDATE archive_seals SET digest=? WHERE archive=?').run(unit.archivalScopes[0].digest,changed.scope);
    db.prepare("UPDATE config SET value=? WHERE key='unit-descriptor'").run(JSON.stringify(unitOwnership(unit)));
    for(const trigger of schema)db.exec(trigger.sql);
    db.exec('COMMIT');assert.deepEqual(guards(db),schema);
    requireArchiveSeals(db,unit);assert.equal(JSON.stringify(archiveInput(db,unit.archivalScopes[0])),JSON.stringify(changed));
  }finally{db.close();}
  writeFileSync(join(f.directory,'unit.json'),JSON.stringify(unit,null,2)+'\n');
  return unit;
}

for(const inline of [false,true])for(const readOnly of [false,true])test(`previously sealed ${inline?'inline':'referenced'} private snapshot refuses ${readOnly?'read-only':'writable'} reopen without rewriting evidence`,()=>{
  const f=fixture(inline),unit=previouslyAcceptedPrivate(f,inline),before=retained(f.directory,unit),descriptor=readFileSync(join(f.directory,'unit.json'));
  let openError:any,reopened:ReturnType<typeof openUnitEngine>|undefined;
  try{reopened=openUnitEngine(f.directory,{readOnly});}catch(error){openError=error;}
  if(reopened)try{
    // Keep export refusal separate: it must not masquerade as open refusal.
    let exportedPrivate=false,exportError:string|undefined;
    try{exportedPrivate=JSON.stringify(reopened.exportForAccount(f.reader.token)).includes(canary);}catch(error){exportError=(error as any).code;}
    console.error('REOPENED_PRIVATE_ARCHIVE',JSON.stringify({inline,readOnly,exportedPrivate,exportError}));
  }finally{reopened.close();}
  assert.equal(openError?.code,'archive_integrity','the constructor itself must refuse the sealed private payload');
  assert.deepEqual(retained(f.directory,unit),before);assert.deepEqual(readFileSync(join(f.directory,'unit.json')),descriptor);
});

for(const inline of [false,true])test(`valid ${inline?'inline':'shared-addressed'} foreign public archive survives both reopen modes exactly`,()=>{
  const f=fixture(inline),before=retained(f.directory,f.unit);
  for(const readOnly of [true,false]){
    const reopened=openUnitEngine(f.directory,{readOnly});try{
      assert.deepEqual(archiveInput(reopened.store.db,f.unit.archivalScopes[0]),f.archive);
      const exported=reopened.exportForAccount(f.reader.token);
      if(!inline){const pages=exported.archives![0].frozenSnapshots.filter((r:RecordRow)=>r.kind==='review-snapshot-page');
        assert.equal(pages.length,1);assert.equal(pages[0].memoir,f.unit.editor.scope);assert.equal(pages[0].data.memoir,foreign);assert.equal(pages[0].data.body,canary);}
    }finally{reopened.close();}
  }
  assert.deepEqual(retained(f.directory,f.unit),before);
});
