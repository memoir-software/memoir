/** Raw, immutable old-producer evidence. Restoring never calls the candidate Engine. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chmodSync,readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
type Cell=string|number|null|{$bytes:string};
interface Founded {memoir:string;manager:string;guidance:string;writing:string;index:string;}
interface Account {account:string;token:string;}
interface Context {session:string;token:string;entry:string;required:string[];assignment:string;scratchpad:string;handoff:string;unfinishedWriting?:unknown;}
export interface CompletionCycle {
  itemNumbers:number[];sent:unknown;batch:string;source:string;launch:{task:string};sessions:Context[];
  handoffs:{task:string;status:string}[];reviews:{token:string}[];publications:{publication:string}[];
  confirmations:{session:string;input:{item:number;result:string;pages?:string[];reason?:string;unsupported?:string[]};result:{item:number;result:string;unconfirmed:number[]}}[];
  outcome:'success'|'partial'|'unable';completion:string;
}
export interface CompletionFixture {
  format:string;producer:{release:string;commit:string;tree:string;srcTree:string;instructionsTree:string;lockfileDigest:string;driverDigest:string;node:string};
  scenario:{at:string;variant:string;memoir:Founded;owner:Account;member:Account;sibling:Founded;siblingOwner:Account;siblingContext:Context;contextLabel:string;outside:Context;child?:string;secondChild?:string;cycles:CompletionCycle[]};
  teaching:{fingerprint:string;pages:number};payload:{schema:{type:string;name:string;tbl_name:string;sql:string|null}[];tables:Record<string,Record<string,Cell>[]>};digest:string;
  trajectory:{operations:string[];digest:string;calls:{operation:string;result:unknown}[]};
}
export const completionVariants=['already-saved','not-saved','mixed-handoff','mixed-publication','published-unable','not-saved-success','public-scopes','ambiguous-confirmations','no-inspection','system-only-handoff'] as const;
export const completionFixtures=Object.fromEntries(completionVariants.map(variant=>[variant,JSON.parse(readFileSync(new URL(`./fixtures/v0325-completions-${variant}.json`,import.meta.url),'utf8'))])) as Record<typeof completionVariants[number],CompletionFixture>;
export const completionReleasedCommit='af668edc56183c67a9be5a41c38fac7499872d5c';
export function restoreV0325CompletionFixture(path:string,f=completionFixtures['already-saved']){
  assert.equal(f.format,'memoir-v0325-completions-fixture-1');assert.equal(f.producer.commit,completionReleasedCommit);
  assert.equal(createHash('sha256').update(JSON.stringify(f.payload)).digest('hex'),f.digest);
  const db=new DatabaseSync(path);
  try{
    db.exec('BEGIN; PRAGMA defer_foreign_keys=ON');
    for(const table of f.payload.schema.filter(r=>r.type==='table'&&r.name!=='sqlite_sequence'))db.exec(table.sql!);
    for(const [table,rows] of Object.entries(f.payload.tables)){
      if(table==='sqlite_sequence')db.exec('DELETE FROM sqlite_sequence');
      for(const row of rows){const values=Object.values(row).map(v=>typeof v==='object'&&v!==null?Buffer.from(v.$bytes,'base64'):v);
        db.prepare(`INSERT INTO "${table}" VALUES(${values.map(()=>'?').join(',')})`).run(...values);}
    }
    for(const index of f.payload.schema.filter(r=>r.type==='index'&&r.sql!==null))db.exec(index.sql!);
    db.exec('COMMIT');assert.equal(db.prepare('PRAGMA quick_check').get()?.quick_check,'ok');assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  }finally{db.close();}
  chmodSync(path,0o600);return structuredClone(f.scenario);
}
