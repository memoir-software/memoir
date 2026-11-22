/** Retained complete-instance backup format. Restoring bytes supplies neither a
 * native descriptor nor current writer authority; native recovery has its own owners. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,readFileSync,writeFileSync,existsSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';import {dirname,join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Engine} from '../src/engine/core.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {backupInstance,restoreInstance,inspectInstanceBackup,authorizeRestoredInstance,instanceSnapshot} from '../src/backup.ts';
import {releasedLocalStorage} from './released-local-storage.ts';
const fixture=()=>{const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-raw-backup-'))),raw=releasedLocalStorage(join(dir,'source'));return {dir,...raw,archive:join(dir,'archive.json'),target:join(dir,'restored.sqlite')};};
const snapshot=(path:string)=>{const db=new DatabaseSync(path,{readOnly:true});try{return instanceSnapshot(db).tables;}finally{db.close();}};
test('raw backup retains exact released rows and an explicit restore hold without inventing native authority',()=>{
 const f=fixture(),before=snapshot(f.database),receipt=backupInstance(f.database,f.archive);
 assert.deepEqual(inspectInstanceBackup(f.archive),receipt);restoreInstance(f.archive,f.target);
 const restored=snapshot(f.target);for(const [name,rows]of Object.entries(before))if(name!=='config')assert.deepEqual(restored[name as keyof typeof restored],rows,name);
 const db=new DatabaseSync(f.target,{readOnly:true});try{assert.ok(db.prepare("SELECT value FROM config WHERE key='restore-hold'").get());}finally{db.close();}
 assert.throws(()=>new (Engine as any)(f.target),{code:'unit_descriptor_required'});
 authorizeRestoredInstance(f.target,receipt.checksum,{sourceStopped:true,recoveryReviewed:true});
 assert.throws(()=>new (Engine as any)(f.target),{code:'unit_descriptor_required'});assert.deepEqual(snapshot(f.database),before);
});
test('raw backup rejects changed bytes and occupied destinations; archive alias inspection remains read-only',()=>{
 const f=fixture();backupInstance(f.database,f.archive);const original=readFileSync(f.archive);
 writeFileSync(f.archive,original.toString().replace('memoir-', 'altered-'));assert.throws(()=>restoreInstance(f.archive,f.target));assert.equal(existsSync(f.target),false);
 writeFileSync(f.archive,original);writeFileSync(f.target,'keep',{mode:0o600});assert.throws(()=>restoreInstance(f.archive,f.target));assert.equal(readFileSync(f.target,'utf8'),'keep');
 const link=join(f.dir,'link.json');symlinkSync(f.archive,link);assert.deepEqual(inspectInstanceBackup(link),inspectInstanceBackup(f.archive));
});
test('nested raw backups retain earlier restore holds and require explicit matching review',()=>{
 const f=fixture(),receipt=backupInstance(f.database,f.archive);restoreInstance(f.archive,f.target);
 assert.throws(()=>authorizeRestoredInstance(f.target,'wrong',{sourceStopped:true,recoveryReviewed:true}));
 assert.throws(()=>authorizeRestoredInstance(f.target,receipt.checksum,{sourceStopped:false,recoveryReviewed:true}));
 const heldArchive=join(f.dir,'held.json'),twice=join(f.dir,'twice.sqlite');backupInstance(f.target,heldArchive);restoreInstance(heldArchive,twice);
 const db=new DatabaseSync(twice,{readOnly:true});try{assert.equal(db.prepare("SELECT * FROM config WHERE key LIKE 'restore-prior-hold:%'").all().length,1);}finally{db.close();}
});
