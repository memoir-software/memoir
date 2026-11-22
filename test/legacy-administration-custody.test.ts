/** Raw historical administration interpretation. The retired mutation producer
 * is not rebuilt; only authentic released rows and explicit negative mutations
 * are inputs. Native delivery/placement coverage belongs to unit-access. */
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,realpathSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {releasedLocalStorage} from './released-local-storage.ts';import {Store,receiptCells} from '../src/store.ts';
import {captureInstallation,inspectInstallationCapture} from '../src/installation-capture.ts';
import {inspectLegacyAdministration} from '../src/legacy-administration-custody.ts';
function fixture(){const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-raw-admin-custody-'))),root=join(dir,'installation'),raw=releasedLocalStorage(root,{currentTeaching:false});return {dir,root,...raw};}
function inspect(f:ReturnType<typeof fixture>,selection={root:'installation',reviewedBy:'Fictional reviewer',rationale:'Inspect exact retained raw administration without replay.'}){const capture=captureInstallation({installation:f.root},join(f.dir,crypto.randomUUID()),{sourceStopped:true}),file=capture.manifest.files.find(x=>x.path==='instance.sqlite')!,store=new Store(join(capture.directory,file.sqlite!.snapshot),{readOnly:true});try{return inspectLegacyAdministration(inspectInstallationCapture(capture.directory),store.db,{root:'installation',path:'instance.sqlite'},selection);}finally{store.close();}}
test('authentic released credential/founding rows are inspected without inventing administrative deliveries',()=>{
 const f=fixture(),s=new Store(f.database,{readOnly:true}),before=s.db.prepare('SELECT * FROM receipts ORDER BY actor,key').all(),credentials=s.list('credential');s.close();const out=inspect(f);assert.equal(out.creations,0);assert.equal(out.access,0);assert.equal(out.owners.size,0);const after=new Store(f.database,{readOnly:true});try{assert.deepEqual(after.db.prepare('SELECT * FROM receipts ORDER BY actor,key').all(),before);assert.deepEqual(after.list('credential'),credentials);}finally{after.close();}
});
for(const [name,selection]of [['wrong root',{root:'another',reviewedBy:'Reviewer',rationale:'Retained evidence'}],['missing reviewer',{root:'installation',reviewedBy:'',rationale:'Retained evidence'}],['missing rationale',{root:'installation',reviewedBy:'Reviewer',rationale:''}]] as const)test(`raw administrative selection refuses ${name}`,()=>{assert.throws(()=>inspect(fixture(),selection),{code:'legacy_host_custody'});});
for(const path of ['access/orphan','creations/orphan','access/orphan/nested'])test(`raw administrative custody refuses uncited ${path}`,()=>{
 const f=fixture();mkdirSync(join(f.root,path),{mode:0o700,recursive:true});assert.throws(()=>inspect(f),{code:'legacy_host_custody'});
});
test('a coherently renamed founding receipt cannot become original completed access delivery',()=>{
 const f=fixture(),s=new Store(f.database);try{const r=s.db.prepare("SELECT * FROM receipts WHERE actor='admin' LIMIT 1").get()!;s.db.prepare("UPDATE receipts SET key='local-access:forged' WHERE actor=? AND key=?").run(r.actor,r.key);}finally{s.close();}assert.throws(()=>inspect(f),/complete captured delivery/);
});
test('unrecognized administrative effect keys and malformed original credential events refuse',()=>{
 const f=fixture(),s=new Store(f.database);try{s.db.prepare('INSERT INTO receipts(actor,key,input,output,refs) VALUES(?,?,?,?,?)').run('admin','unknown-operation',...receiptCells(s.db,['access','synthetic-negative'],{}));}finally{s.close();}assert.throws(()=>inspect(f),/unsupported operation key/);
 const other=fixture(),raw=new Store(other.database);try{raw.db.prepare("UPDATE events SET audience='memoir' WHERE type='credential_replaced'").run();}finally{raw.close();}assert.throws(()=>inspect(other),/Invalid original credential event/);
});
