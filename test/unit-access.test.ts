import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,realpathSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalUnit} from '../src/unit-creation.ts';
import {openUnitEngine} from '../src/unit.ts';
import {changeUnitAccess,previewUnitAccess} from '../src/unit-access.ts';
import {type AccessRequest,type AccessHooks,validateAccessRequest} from '../src/access-operation.ts';
import {Engine} from '../src/engine/core.ts';
import {digest,receiptCells} from '../src/store.ts';
import {inventoryHandoverFiles} from '../src/unit-handover-files.ts';
const endpoint='http://127.0.0.1:4321/v1/commands';
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
function fixture(t:any){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-unit-access-')),dir=join(root,'unit');
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const created=createLocalUnit(dir,'workshop',{name:'Workshop',account:'Owner',endpoint});
  const request:AccessRequest={operation:'grant',memoir:created.memoir,name:'Participant',scope:null,endpoint,connection:'workshop'};
  return {root,dir,created,request};
}
const inspect=<T>(directory:string,fn:(e:Engine)=>T)=>{const e=openUnitEngine(directory);try{return fn(e);}finally{e.close();}};
const stages:Parameters<NonNullable<AccessHooks['at']>>[0][]=['request','staged','committed','connection','complete','cleaned'];
for(const stage of stages)test(`unit grant resumes ${stage} with one participant and one exact delivery`,t=>{
  const f=fixture(t);assert.throws(()=>changeUnitAccess(f.dir,'grant',f.request,{at:s=>{if(s===stage)throw Error('cut');}}),/cut/);
  const result=changeUnitAccess(f.dir,'grant',f.request);assert.deepEqual(changeUnitAccess(f.dir,'grant',f.request),result);
  inspect(f.dir,e=>{assert.equal(e.store.list('account',{memoir:f.created.memoir}).length,2);assert.equal(e.connectionAccess(read(result.connection!).token).account,result.credential);});
});

test('access and creation accept a public command address under a path prefix, and nothing else',t=>{
  // A reverse proxy publishes a server's /v1/commands under /m/NAME/ (#1212).
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-unit-prefix-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const public_='https://memoir.example/m/workshop/v1/commands';
  const created=createLocalUnit(join(root,'unit'),'workshop',{name:'Workshop',account:'Owner',endpoint:public_});
  const grant=(at:string):AccessRequest=>({operation:'grant',memoir:created.memoir,name:'Participant',scope:null,endpoint:at,connection:'workshop'});
  for(const at of [public_,'https://memoir.example/v1/commands','http://127.0.0.1:4321/v1/commands'])assert.equal((validateAccessRequest(grant(at)) as {endpoint:string}).endpoint,at);
  for(const at of ['https://memoir.example/m/workshop/v1/commands/','https://memoir.example/m/workshop/v1/memory','https://memoir.example/v1/mcp','https://memoir.example/m/workshop/xv1/commands'])
    assert.throws(()=>validateAccessRequest(grant(at)),{code:'access_endpoint'},at);
  const result=changeUnitAccess(join(root,'unit'),'grant',grant(public_));assert.equal(read(result.connection!).endpoint,public_);
  assert.throws(()=>createLocalUnit(join(root,'other'),'workshop',{name:'Workshop',account:'Owner',endpoint:'https://memoir.example/m/workshop/v1/mcp'}),{code:'creation_endpoint'});
});
test('unit access keeps participant history and suppresses superseded connections',t=>{
  const f=fixture(t),db=join(f.dir,'unit.sqlite'),before=readFileSync(db);
  assert.equal(previewUnitAccess(f.dir,f.request).applied,false);assert.deepEqual(readFileSync(db),before);assert.equal(existsSync(join(f.dir,'access')),false);
  const granted=changeUnitAccess(f.dir,'unit-installation',f.request),old=read(granted.connection!).token;
  const replace:AccessRequest={operation:'replace',credential:granted.credential,scope:[f.created.memoir],endpoint,connection:'workshop'};
  const next=changeUnitAccess(f.dir,'replace',replace),token=read(next.connection!).token;
  assert.equal(next.credential,granted.credential);assert.equal(changeUnitAccess(f.dir,'unit-installation',f.request).connection,null);
  const revoke:AccessRequest={operation:'revoke',credential:granted.credential};changeUnitAccess(f.dir,'revoke',revoke);
  assert.equal(changeUnitAccess(f.dir,'replace',replace).access,'superseded');assert.equal(changeUnitAccess(f.dir,'replace',replace).connection,null);
  inspect(f.dir,e=>{assert.throws(()=>e.connectionAccess(old));assert.throws(()=>e.connectionAccess(token));assert.equal(e.connectionAccess(read(f.created.connection!).token).account,f.created.account);});
});

test('lost committed unit grant receipt refuses without another participant',t=>{
  const f=fixture(t);
  assert.throws(()=>changeUnitAccess(f.dir,'grant',f.request,{at:s=>{if(s==='committed')throw Error('cut');}}),/cut/);
  inspect(f.dir,e=>{
    e.store.db.prepare("DELETE FROM receipts WHERE actor='unit-access' AND key='grant'").run();
    const accounts=e.store.list('account');assert.throws(()=>changeUnitAccess(f.dir,'grant',f.request),{code:'access_receipt_missing'});assert.deepEqual(e.store.list('account'),accounts);
  });
});

test('zero-secret revoke retains an exact event witness across missing receipt',t=>{
  const f=fixture(t);inspect(f.dir,e=>e.revokeCredential(f.created.account!));
  const request:AccessRequest={operation:'revoke',credential:f.created.account!};
  assert.throws(()=>changeUnitAccess(f.dir,'revoke',request,{at:s=>{if(s==='committed')throw Error('cut');}}),/cut/);
  inspect(f.dir,e=>{
    e.store.db.prepare("DELETE FROM receipts WHERE actor='unit-access' AND key='revoke'").run();
    const before=e.store.db.prepare('SELECT * FROM events').all();
    assert.throws(()=>changeUnitAccess(f.dir,'revoke',request),{code:'access_receipt_missing'});
    assert.deepEqual(e.store.db.prepare('SELECT * FROM events').all(),before);
  });
});

test('missing revoked original credential is damage, not routine supersession',t=>{
  const f=fixture(t),old=read(f.created.connection!).token;
  const request:AccessRequest={operation:'replace',credential:f.created.account!,scope:null,endpoint,connection:'workshop'};
  const result=changeUnitAccess(f.dir,'replace',request),files=readFileSync(result.connection!);
  inspect(f.dir,e=>e.store.db.prepare('DELETE FROM records WHERE id=?').run(digest(old)));
  assert.throws(()=>changeUnitAccess(f.dir,'replace',request),{code:'access_credential_evidence'});assert.deepEqual(readFileSync(result.connection!),files);
});

test('ambiguous old uncommitted staging is preserved for reconciliation',t=>{
  const f=fixture(t);assert.throws(()=>changeUnitAccess(f.dir,'grant',f.request,{at:s=>{if(s==='staged')throw Error('cut');}}),/cut/);
  const file=join(f.dir,'access','grant','prepared.json'),plan=read(file);plan.format='memoir-access-1';delete plan.witness;
  writeFileSync(file,JSON.stringify(plan,null,2)+'\n');const before=readFileSync(file);
  assert.throws(()=>changeUnitAccess(f.dir,'grant',f.request),{code:'access_staging_evidence'});assert.deepEqual(readFileSync(file),before);
});

test('handover excludes completed exact access delivery but refuses missing files',t=>{
  const f=fixture(t),result=changeUnitAccess(f.dir,'grant',f.request);
  inspect(f.dir,e=>{const inventory=inventoryHandoverFiles(f.dir,e.store.db,e.store.unit!);assert.equal(inventory.files.some(x=>x.startsWith('access')),false);});
  rmSync(result.connection!);
  inspect(f.dir,e=>assert.throws(()=>inventoryHandoverFiles(f.dir,e.store.db,e.store.unit!)));
});

for(const damage of ['account-state','owner','scope'] as const)test(`unit replay refuses changed ${damage} authority`,t=>{
  const f=fixture(t),result=changeUnitAccess(f.dir,'grant',f.request),token=read(result.connection!).token;
  inspect(f.dir,e=>{
    const r=e.store.get(damage==='scope'?digest(token):result.credential)!;
    if(damage==='account-state')r.state='inactive';else if(damage==='owner')r.data.owner=true;else r.data.memoirs=[f.created.memoir];
    e.store.put(r);
  });
  const before=readFileSync(result.connection!);
  assert.throws(()=>changeUnitAccess(f.dir,'grant',f.request),{code:'access_credential_evidence'});assert.deepEqual(readFileSync(result.connection!),before);
});

for(const target of ['root','result','connection','witness','event'] as const)test(`unknown staged ${target} fields refuse without overwriting evidence`,t=>{
  const f=fixture(t),request:AccessRequest=target==='event'?{operation:'revoke',credential:f.created.account!}:f.request;
  assert.throws(()=>changeUnitAccess(f.dir,'operation',request,{at:s=>{if(s==='staged')throw Error('cut');}}),/cut/);
  const path=join(f.dir,'access','operation','prepared.json'),plan=read(path);
  const object=target==='root'?plan:target==='event'?plan.witness.event:plan[target];object.unrecognizedEvidence='Retain for investigation';
  writeFileSync(path,JSON.stringify(plan,null,2)+'\n');const before=readFileSync(path);
  const counts=inspect(f.dir,e=>({accounts:e.store.list('account').length,credentials:e.store.list('credential').length,events:e.store.db.prepare('SELECT count(*) n FROM events').get()!.n}));
  assert.throws(()=>changeUnitAccess(f.dir,'operation',request),{code:'access_staging_evidence'});assert.deepEqual(readFileSync(path),before);
  assert.deepEqual(inspect(f.dir,e=>({accounts:e.store.list('account').length,credentials:e.store.list('credential').length,events:e.store.db.prepare('SELECT count(*) n FROM events').get()!.n})),counts);
});

test('committed v1 staging still delivers through its exact native placement receipt',t=>{
  const f=fixture(t);
  assert.throws(()=>changeUnitAccess(f.dir,'grant',f.request,{at:s=>{if(s==='committed')throw Error('cut');}}),/cut/);
  const path=join(f.dir,'access','grant','prepared.json'),plan=read(path);plan.format='memoir-access-1';delete plan.witness;
  const bytes=JSON.stringify(plan,null,2)+'\n';writeFileSync(path,bytes);
  inspect(f.dir,e=>{
    const r=e.store.receipt('unit-access','grant')!;
    const cells=receiptCells(e.store.db,JSON.parse(r.input),{...r.output,preparedHash:digest(bytes)});
    e.store.db.prepare("UPDATE receipts SET input=?,output=?,refs=? WHERE actor='unit-access' AND key='grant'").run(...cells);
  });
  const result=changeUnitAccess(f.dir,'grant',f.request);assert.equal(result.access,'active');assert.equal(result.credential,plan.result.account);
  assert.equal(read(result.connection!).token,plan.connection.token);
});
