/** Immutable released producer state; restoring never executes the candidate. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chmodSync,readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import type {CompletionFixture,CompletionCycle} from './v0325-completions-fixture.ts';
export interface DraftCycle extends CompletionCycle {
 drafts:{session:string;input:{page:string|null;text:string};result:{page:string;revision:string}}[];
 edits:{session:string;input:{page:string;revision?:string;edits:{old:string;new:string}[]};result:{page:string;revision:string}}[];
 reverts:{session:string;page:string;result:{page:string;status:string}}[];
}
export interface DraftFixture extends Omit<CompletionFixture,'scenario'> {
 scenario:Omit<CompletionFixture['scenario'],'cycles'|'child'|'secondChild'>&{orphan?:string;orphanParent?:string;cycles:DraftCycle[]};
}
export const draftVariants=['edit-only','whitespace-edits','write-edit','edit-write','revert-new','revert-new-branch','revert-existing','revert-redraft','handoff-edit-revert','review-edit-handoff','publication-cycles'] as const;
export const draftFixtures=Object.fromEntries(draftVariants.map(v=>[v,JSON.parse(readFileSync(new URL(`./fixtures/v0325-drafts-${v}.json`,import.meta.url),'utf8'))])) as Record<typeof draftVariants[number],DraftFixture>;
export const draftReleasedCommit='af668edc56183c67a9be5a41c38fac7499872d5c';
export function restoreV0325DraftFixture(path:string,f=draftFixtures['edit-only']){
 assert.equal(f.format,'memoir-v0325-drafts-fixture-1');assert.equal(f.producer.commit,draftReleasedCommit);
 assert.equal(createHash('sha256').update(JSON.stringify(f.payload)).digest('hex'),f.digest);
 const db=new DatabaseSync(path);
 try{
  db.exec('BEGIN; PRAGMA defer_foreign_keys=ON');
  for(const table of f.payload.schema.filter(r=>r.type==='table'&&r.name!=='sqlite_sequence'))db.exec(table.sql!);
  for(const [table,rows] of Object.entries(f.payload.tables)){
   if(table==='sqlite_sequence')db.exec('DELETE FROM sqlite_sequence');
   for(const row of rows){const values=Object.values(row).map(v=>typeof v==='object'&&v!==null?Buffer.from(v.$bytes,'base64'):v);db.prepare(`INSERT INTO "${table}" VALUES(${values.map(()=>'?').join(',')})`).run(...values);}
  }
  for(const index of f.payload.schema.filter(r=>r.type==='index'&&r.sql!==null))db.exec(index.sql!);
  db.exec('COMMIT');assert.equal(db.prepare('PRAGMA quick_check').get()?.quick_check,'ok');assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{db.close();}
 chmodSync(path,0o600);return structuredClone(f.scenario);
}
