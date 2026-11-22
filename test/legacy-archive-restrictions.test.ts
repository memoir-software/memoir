import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import type {Engine} from '../src/engine/core.ts';
import {releasedStorage} from './released-storage.ts';
import {fixtureTeaching,prepare} from './helpers.ts';
import {digest} from '../src/store.ts';
import {storedRow} from '../src/content.ts';
import {archiveInput,type UnitArchiveSeed,type ArchiveHistoryRow,type ArchiveEvent} from '../src/archive-storage.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';

function fixture(scope:'ordinary'|'guidance'|'all'){
  const {dir,m,store}=releasedStorage();
  let seed:UnitArchiveSeed;
  try{
    seed={memoir:m.memoir,ordinaryRoot:m.index,editorScope:m.manager,editorRoot:store.get(m.manager)!.data.index,
      archives:([['guidance',m.guidance],['writing',m.writing]] as const).map(([kind,audience])=>({
        scope:audience,root:store.get(audience)!.data.index,kind,
        records:store.db.prepare('SELECT * FROM records WHERE memoir=? ORDER BY rowid').all(audience).map(r=>storedRow(store.db,r)),
        history:store.db.prepare('SELECT seq,revision,memoir,page,reason FROM history_order WHERE memoir=? ORDER BY seq').all(audience) as unknown as ArchiveHistoryRow[],
        events:store.db.prepare('SELECT * FROM events WHERE memoir=? ORDER BY seq').all(audience).map(r=>storedRow<ArchiveEvent>(store.db,r)),
      }))};
  }finally{store.close();}
  const directory=join(dir,'unit');
  const {engine:e,unit}=createUnitEngine(directory,'Previously sealed fictional unit','archive-fixture',{archiveSeed:seed,systemPages:fixtureTeaching});
  const owner=e.createCredential(m.memoir,'Fixture owner','owner'),member=e.createCredential(m.memoir,'Fixture member');
  const scopes=scope==='all'?undefined:scope==='ordinary'?[m.memoir]:[m.memoir,m.guidance];
  // Existing archive allowlists can have these historical values. New live
  // credentials cannot invent an archive scope using the administrative API.
  if(scopes)for(const account of [owner,member]){
    const record=e.store.get(digest(account.token))!;
    record.data.memoirs=scopes;e.store.put(record);
  }
  return {e,m,unit,seed,directory,owner,member,scopes};
}

for(const scope of ['ordinary','guidance','all'] as const)test(`sealed archive ${scope} audience applies to discovery, historical reads and every export`,()=>{
  const x=fixture(scope),expected=scope==='ordinary'?[]:scope==='guidance'?['report-guidance']:['report-guidance','writing-guidance'];
  const check=(e:Engine)=>{
    for(const a of x.unit.archivalScopes)assert.deepEqual(archiveInput(e.store.db,a),x.seed.archives.find(s=>s.scope===a.scope));
    for(const c of [x.owner,x.member]){
      assert.deepEqual(e.store.get(digest(c.token))!.data.memoirs,x.scopes);
      const s=e.contexts.open(c.token,e.contexts.newId([c.token]));prepare(e,s.token,s.entry);
      assert.deepEqual(e.archiveCommand(s.token,x.m.memoir,undefined,'archives',{}).archives.map((a:any)=>a.archive),expected);
      for(const archive of ['report-guidance','writing-guidance']){
        if(expected.includes(archive)){
          const reader=e.archival(e.session(s.token),archive),entry=reader.list().pages.find(p=>p.page==='index')!;
          assert.equal(e.archiveCommand(s.token,x.m.memoir,archive,'history_read',{page:entry.page,snapshot:entry.snapshot}).status,'delivered');
          assert.equal(e.store.db.prepare('SELECT 1 FROM credits WHERE session=? AND page=?').get(s.session,reader.descriptor.root),undefined);
        }else{
          assert.throws(()=>e.archival(e.session(s.token),archive),{code:'unavailable'});
          assert.throws(()=>e.archiveCommand(s.token,x.m.memoir,archive,'page_history',{page:'index'}),{code:'unavailable'});
        }
      }
      for(const exported of [e.exportMemoir(s.token,x.m.memoir),e.exportForAccount(c.token),e.inspectExportForAccount(c.token,undefined,snapshot=>snapshot)]){
        assert.deepEqual((exported.archives??[]).map((a:any)=>a.archive),expected);
      }
      assert.equal(e.allowed(e.session(s.token),x.m.manager),scope==='all'&&c===x.owner);
    }
    assert.throws(()=>e.createCredential(x.m.memoir,'No invented live archive scope','ordinary',[x.m.memoir,x.m.guidance]),{code:'unavailable'});
  };
  try{check(x.e);}finally{x.e.close();}
  const reopened=openUnitEngine(x.directory);
  let replaced:ReturnType<Engine['replaceCredentialSecret']>;
  try{
    check(reopened);
    replaced=reopened.replaceCredentialSecret(x.member.credential,[x.m.memoir]);
    assert.throws(()=>reopened.exportForAccount(x.member.token),{code:'unavailable'});
    assert.deepEqual(reopened.exportForAccount(replaced.token).archives,[]);
  }finally{reopened.close();}
  const again=openUnitEngine(x.directory);
  try{
    assert.throws(()=>again.exportForAccount(x.member.token),{code:'unavailable'});
    assert.deepEqual(again.exportForAccount(replaced!.token).archives,[]);
  }finally{again.close();}
});
