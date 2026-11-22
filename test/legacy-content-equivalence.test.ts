import {createHash} from 'node:crypto';
/** Physical encoding variations of authentic histories; these are not new producer runs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {navigationFixtures,restoreV0325NavigationFixture} from './v0325-navigation-fixture.ts';
import {storedRow,storeText,validateContentReferences,readText} from '../src/content.ts';
import {convertLegacyUnit} from '../src/legacy-unit-conversion.ts';
import {loadSystem} from '../src/system.ts';

for(const variant of ['requirement','rebase','writer-branch-read'] as const)test(`memory import accounts for omitted publications across equivalent encodings: ${variant}`,()=>{
  const fixture=navigationFixtures[variant],dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-legacy-content-'))),source=join(dir,'source.sqlite');
  restoreV0325NavigationFixture(source,fixture);
  const mapping={
    format:'memoir-memory-import-1',memoir:fixture.scenario.memoir.memoir,reviewedBy:'Fictional storage reviewer',reviewedAt:fixture.scenario.at,
    rationale:'Compare equivalent storage encodings of a fictional memory.',
    history:{mode:'preserve',rationale:'Retain the compatible fictional page history.'},
    guidanceDisposition:'Use fresh teaching for the imported unit.',
    companions:[],owner:{name:'New fictional owner',endpoint:'http://127.0.0.1:4321/v1/commands'},
  };
  const convert=(name:string)=>{
    const before=readFileSync(source),sha256=createHash('sha256').update(before).digest('hex');
    const host=join(dir,name);
    mkdirSync(host,{mode:0o700});
    const result=convertLegacyUnit(source,sha256,join(host,'unit'),`content-equivalence-${name}`,mapping,{systemPages:loadSystem()});
    try{
      assert.equal(result.conversion.profile,'memory-and-attribution-v1');
      assert.equal(result.conversion.conversionReady,false);
      assert.equal(result.engine.store.db.prepare("SELECT count(*) AS n FROM events WHERE type='publication'").get()?.n,0);
      return result.conversion;
    }finally{result.engine.close();assert.deepEqual(readFileSync(source),before);}
  };
  const inline=convert('inline'),db=new DatabaseSync(source);
  try{
    const logicalEvents=()=>db.prepare('SELECT * FROM events ORDER BY seq').all().map(r=>storedRow(db,r)),before=logicalEvents();
    const publications=db.prepare("SELECT * FROM events WHERE type='publication' ORDER BY seq").all();assert.ok(publications.length>0);
    db.exec('BEGIN');
    for(const raw of publications){
      const event=storedRow<any>(db,raw),data=JSON.parse(String(raw.data)),refs:string[]=raw.refs?JSON.parse(String(raw.refs)):[];
      assert.equal(typeof event.data.publication,'string');assert.ok(!refs.includes('/publication'));
      // The storage format permits an address at this field, even when the
      // usual producer's short ID would be encoded inline. Preserve its value.
      data.publication=storeText(db,event.data.publication);refs.push('/publication');
      db.prepare('UPDATE events SET data=?,refs=? WHERE seq=?').run(JSON.stringify(data),JSON.stringify(refs),raw.seq);
    }
    db.exec('COMMIT');assert.deepEqual(logicalEvents(),before);
    for(const raw of db.prepare("SELECT * FROM events WHERE type='publication'").all())validateContentReferences({data:raw.data,refs:raw.refs},address=>readText(db,address));
  }finally{db.close();}
  const addressed=convert('addressed');
  assert.notEqual(addressed.sourceSnapshotSha256,inline.sourceSnapshotSha256);
  assert.equal(addressed.coverageDigest,inline.coverageDigest);
  assert.equal(addressed.omissionDigest,inline.omissionDigest);
  assert.deepEqual(addressed.omitted,inline.omitted);
  assert.ok(addressed.omitted.events>0);
});
