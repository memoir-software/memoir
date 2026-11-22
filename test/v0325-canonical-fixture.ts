/** Independent used-state fixture: exact raw released rows, never candidate founding. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chmodSync,readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
type Cell=string|number|null|{$bytes:string};
interface Schema {type:string;name:string;tbl_name:string;sql:string|null;}
interface Founded {memoir:string;manager:string;guidance:string;writing:string;index:string;}
interface Account {account:string;token:string;}
interface Context {session:string;token:string;entry:string;}
interface Fixture {
  format:string;producer:{release:string;commit:string;tree:string;srcTree:string;instructionsTree:string;lockfileDigest:string;driverDigest:string;node:string};
  scenario:{at:string;memoir:Founded;owner:Account;member:Account;revoked:Account;replacement:{credential:string;token:string};
    oldMemberContext:Context;sibling:Founded;siblingOwner:Account;siblingContext:Context;contextLabel:string;outside:Context;parent:string;child:string;
    batch:string;source:string;launch:{task:string};worker:Context;review:{token:string};earlierReview:{token:string};publication:{publication:string};
    cycles:{batch:string;source:string;launch:{task:string};worker:Context;review:{token:string};publication:{publication:string}}[]};
  teaching:{fingerprint:string;pages:number};payload:{schema:Schema[];tables:Record<string,Record<string,Cell>[]>};digest:string;
  trajectory:{operations:string[];digest:string};
}
export const canonicalReleaseFixture:Fixture=JSON.parse(readFileSync(new URL('./fixtures/v0325-canonical.json',import.meta.url),'utf8'));
export const canonicalClockReleaseFixture:Fixture=JSON.parse(readFileSync(new URL('./fixtures/v0325-canonical-clock.json',import.meta.url),'utf8'));
export const canonicalReleasedCommit='af668edc56183c67a9be5a41c38fac7499872d5c';
export function restoreV0325CanonicalFixture(path:string,f=canonicalReleaseFixture){
  assert.ok(['memoir-v0325-canonical-fixture-1','memoir-v0325-canonical-clock-fixture-1'].includes(f.format));assert.equal(f.producer.commit,canonicalReleasedCommit);
  assert.equal(createHash('sha256').update(JSON.stringify(f.payload)).digest('hex'),f.digest);
  const db=new DatabaseSync(path);
  try{
    db.exec('BEGIN; PRAGMA defer_foreign_keys=ON');
    for(const table of f.payload.schema.filter(r=>r.type==='table'&&r.name!=='sqlite_sequence'))db.exec(table.sql!);
    for(const [table,rows] of Object.entries(f.payload.tables)){
      if(table==='sqlite_sequence')db.exec('DELETE FROM sqlite_sequence');
      for(const record of rows){const values=Object.values(record).map(v=>typeof v==='object'&&v!==null?Buffer.from(v.$bytes,'base64'):v);
        db.prepare(`INSERT INTO "${table}" VALUES(${values.map(()=>'?').join(',')})`).run(...values);}
    }
    for(const index of f.payload.schema.filter(r=>r.type==='index'&&r.sql!==null))db.exec(index.sql!);
    db.exec('COMMIT');
    assert.equal(db.prepare('PRAGMA quick_check').get()?.quick_check,'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  }finally{db.close();}
  chmodSync(path,0o600);return structuredClone(f.scenario);
}
