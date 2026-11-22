/** Native private operator admission; no provider or installed service. */
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,readFileSync,writeFileSync,readdirSync,lstatSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {delegatedAdmin} from '../src/delegated-admin.ts';
import {createLocalUnit} from '../src/unit-creation.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {fenceUnitSource} from '../src/unit-fencing.ts';
import {holdUnitForRestore} from '../src/unit.ts';
import {releasedLocalStorage} from './released-local-storage.ts';
import {fixtureTeaching} from './helpers.ts';

const endpoint='http://127.0.0.1:9/v1/commands';
const write=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value),{mode:0o600});
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.MEMOIR_DELEGATED_EVIDENCE_DIR??tmpdir(),'memoir-delegated-admission-'))),directory=join(root,'selected'),peer=join(root,'peer');
  const selected=createLocalUnit(directory,'selected',{name:'selected',account:'Selected owner',endpoint});
  const other=createLocalUnit(peer,'peer',{name:'peer',account:'Peer owner',endpoint});
  const authority=join(root,'authority.json'),descriptor=join(root,'descriptor.json');
  delegatedAdmin(['key-new',authority,other.memoir,'peer-key']);
  const publicDescriptor=delegatedAdmin(['descriptor',authority,other.memoir]);assert.ok('fingerprint' in publicDescriptor);write(descriptor,publicDescriptor);
  const grant=(source=selected.memoir,path=directory)=>delegatedAdmin(['grant',path,source,descriptor,'--authenticated-fingerprint',publicDescriptor.fingerprint]);
  const revoke=(id:string,path=directory)=>delegatedAdmin(['revoke',path,id]);
  return {root,directory,peer,selected,other,descriptor,publicDescriptor,grant,revoke};
}
function inventory(root:string):unknown {
  return readdirSync(root).sort().map(name=>{const path=join(root,name),stat=lstatSync(path);return stat.isDirectory()?{name,mode:stat.mode,children:inventory(path)}:{name,mode:stat.mode,bytes:readFileSync(path).toString('base64')};});
}
/** Inspect the current live fixture, before closing it as retained evidence.
 * The existing writable opener may change SQLite header counters on refusal. */
function logicalState(directory:string){
  const db=new DatabaseSync(join(directory,'unit.sqlite'),{readOnly:true});
  try{
    const schema=db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name').all();
    const tables=Object.fromEntries(schema.filter(r=>r.type==='table').map(r=>{
      const name=String(r.name),rows=db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'"').all();
      return [name,rows.map(r=>JSON.stringify(r)).sort()];
    }));
    return {schema,tables};
  }finally{db.close();}
}
function inspect<T>(directory:string,fn:(e:ReturnType<typeof openUnitEngine>)=>T){const e=openUnitEngine(directory);try{return fn(e);}finally{e.close();}}
const grants=(directory:string)=>inspect(directory,e=>e.store.list('delegated-read-grant'));

test('native grant and revoke select only the ordinary memoir and preserve the peer byte-for-byte',()=>{
  const f=fixture(),peerBefore=inventory(f.peer),first=f.grant();
  assert.ok(first&&'grant' in first);const id=first.grant as string;
  assert.deepEqual(f.revoke(id),{grant:id,revoked:true});assert.deepEqual(f.revoke(id),{grant:id,revoked:true});
  assert.equal(grants(f.directory).length,1);assert.equal(grants(f.directory)[0].memoir,f.selected.memoir);assert.equal(grants(f.directory)[0].state,'revoked');
  const second=f.grant();assert.ok(second&&'grant' in second);assert.notEqual(second.grant,id,'every deliberate grant creates a fresh grant');
  inspect(f.directory,e=>{for(const kind of ['task','allocation','run','inference-call'])assert.equal(e.store.list(kind).length,0);assert.equal(e.store.list('account').length,1);});
  assert.deepEqual(inventory(f.peer),peerBefore);
  inspect(f.peer,e=>assert.equal(e.connectionAccess(read(f.other.connection!).token).account,f.other.account));
});

test('native selected identity, descriptor and revoke-kind refusals commit no grant change',()=>{
  const f=fixture(),valid=f.grant();assert.ok(valid&&'grant' in valid);
  const peerGrant=delegatedAdmin(['grant',f.peer,f.other.memoir,f.descriptor,'--authenticated-fingerprint',f.publicDescriptor.fingerprint]);
  assert.ok(peerGrant&&'grant' in peerGrant);
  const before=grants(f.directory),peerBefore=inventory(f.peer);
  const editor=read(join(f.directory,'unit.json')).editor.scope;
  for(const source of [editor,f.other.memoir,'unknown'])assert.throws(()=>f.grant(source));
  for(const id of ['unknown',f.selected.account!,f.other.account!])assert.throws(()=>f.revoke(id));
  assert.throws(()=>f.revoke(peerGrant.grant as string));
  write(f.descriptor,{...f.publicDescriptor,fingerprint:'wrong'});assert.throws(()=>f.grant());
  assert.deepEqual(grants(f.directory),before);
  assert.deepEqual(inventory(f.peer),peerBefore);assert.equal(grants(f.peer).length,1);
});

test('raw database paths and legacy directories refuse instead of falling back to a legacy engine',()=>{
  const f=fixture(),legacy=join(f.root,'legacy');releasedLocalStorage(legacy);
  const before=grants(f.directory),legacyBefore=inventory(legacy);
  for(const path of [join(f.directory,'unit.sqlite'),legacy,join(legacy,'instance.sqlite')]){
    assert.throws(()=>f.grant(f.selected.memoir,path));assert.throws(()=>f.revoke('unknown',path));
  }
  assert.deepEqual(grants(f.directory),before);assert.deepEqual(inventory(legacy),legacyBefore);
});

for(const refusal of ['missing-descriptor','mismatched-descriptor','missing-host','restore-hold','integrity-halt','development-pause','host-restore','fenced','stale-teaching'])test(`native ${refusal} refuses both grant and revoke without logical state mutation`,()=>{
  const f=fixture(),first=f.grant();assert.ok(first&&'grant' in first);
  let directory=f.directory,source=f.selected.memoir;
  if(refusal==='missing-descriptor')renameSync(join(directory,'unit.json'),join(directory,'unit.json.held'));
  if(refusal==='mismatched-descriptor'){const unit=read(join(directory,'unit.json'));write(join(directory,'unit.json'),{...unit,editor:{...unit.editor,scope:f.other.memoir}});}
  if(refusal==='missing-host')renameSync(join(directory,'host-placement.json'),join(directory,'host-placement.json.held'));
  if(['restore-hold','integrity-halt','development-pause'].includes(refusal))inspect(directory,e=>e.store.db.prepare('INSERT INTO config VALUES(?,?)').run(refusal,'Fictional held evidence'));
  if(refusal==='host-restore')holdUnitForRestore(directory,{memoir:f.selected.memoir,generation:1,operation:'fictional-restore',processesStopped:true});
  if(refusal==='fenced')fenceUnitSource(directory,{memoir:f.selected.memoir,generation:1,operation:'fictional-fence'});
  if(refusal==='stale-teaching'){
    directory=join(f.root,'stale');const stale=createLocalUnit(directory,'stale',{name:'stale',account:'Stale owner',endpoint},{systemPages:fixtureTeaching});source=stale.memoir;
  }
  const before=logicalState(directory),peerBefore=inventory(f.peer);
  if(process.env.MEMOIR_DELEGATED_EVIDENCE_DIR){write(join(f.root,'logical-before.json'),before);writeFileSync(join(f.root,'selected-main-before.bytes'),readFileSync(join(directory,'unit.sqlite')),{mode:0o600});}
  const expected=({'restore-hold':'restore_held','integrity-halt':'integrity_halt','development-pause':'development_paused','stale-teaching':'system_version'} as Record<string,string>)[refusal];
  for(const call of [()=>f.grant(source,directory),()=>f.revoke(first.grant as string,directory)]){
    if(expected)assert.throws(call,{code:expected});else assert.throws(call);
  }
  const after=logicalState(directory);
  if(process.env.MEMOIR_DELEGATED_EVIDENCE_DIR){write(join(f.root,'logical-after.json'),after);writeFileSync(join(f.root,'selected-main-after.bytes'),readFileSync(join(directory,'unit.sqlite')),{mode:0o600});}
  assert.deepEqual(after,before);assert.deepEqual(inventory(f.peer),peerBefore);
  inspect(f.peer,e=>assert.equal(e.connectionAccess(read(f.other.connection!).token).account,f.other.account));
});
