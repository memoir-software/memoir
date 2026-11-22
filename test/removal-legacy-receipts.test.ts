/** Authentic historical receipts retain their exact meanings during raw selection;
 * old same-Store combined-startup producers are deliberately retired. */
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync}from'node:fs';import{tmpdir}from'node:os';import{join}from'node:path';
import {restoreV0325UsedFixture} from './v0325-used-fixture.ts';import {Store,receiptCells} from '../src/store.ts';import{resolveJson}from'../src/content.ts';import{selectMemoirRemoval}from'../src/removal-selection.ts';
const fixture=()=>{const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-raw-receipts-'))),path=join(dir,'source.sqlite'),f=restoreV0325UsedFixture(path);return {...f,store:new Store(path)};};
test('raw selection preserves survivor receipt bytes and refuses unexpected known-operation output',()=>{
 const f=fixture(),s=f.store;try{const unit=[f.memoir.memoir,f.memoir.manager,f.memoir.guidance,f.memoir.writing],before=s.db.prepare('SELECT * FROM receipts ORDER BY actor,key').all(),p=selectMemoirRemoval(s,unit),survivor=before.filter(r=>JSON.stringify(resolveJson(s.db,r,'output')).includes(f.sibling.memoir));assert.ok(survivor.length);assert.ok(survivor.every(r=>!p.receipts.some(q=>q.actor===r.actor&&q.key===r.key)));assert.deepEqual(s.db.prepare('SELECT * FROM receipts ORDER BY actor,key').all(),before);
 const found=before.find(r=>JSON.parse(String(r.input))[0]==='found')!;const output=resolveJson(s.db,found,'output');s.db.prepare('UPDATE receipts SET input=?,output=?,refs=? WHERE actor=? AND key=?').run(...receiptCells(s.db,JSON.parse(String(found.input)),{...output,unexpected:'Synthetic negative field'}),found.actor,found.key);assert.throws(()=>selectMemoirRemoval(s,unit),{code:'removal_unsupported'});
 }finally{s.close();}
});
