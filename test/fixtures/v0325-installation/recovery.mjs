/** Executes unchanged release APIs on copied fictional roots. No worker launch. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
const [source,out]=process.argv.slice(2),load=p=>import(pathToFileURL(join(source,p)).href);
const {MemoirClient}=await load('src/memoir-client.ts'),{ClientStateStore}=await load('src/client-state.ts');
const {changeLocalAccess}=await load('src/local-access.ts');
const {Engine}=await load('src/engine/core.ts');
const hash=b=>createHash('sha256').update(b).digest('hex');
const json=(name,value)=>writeFileSync(join(out,name),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
const scenario=JSON.parse(readFileSync(join(out,'original-binding.json'),'utf8')).scenario;
const encode=v=>typeof v==='bigint'?{integer:String(v)}:ArrayBuffer.isView(v)?{blob:Buffer.from(v.buffer,v.byteOffset,v.byteLength).toString('hex')}:v;
function logical(path){const db=new DatabaseSync(path,{readOnly:true});try{
  const names=db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='table' ORDER BY name").all();
  const tables=names.map(({name,sql})=>{const q=db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'"');q.setReadBigInts(true);return {name,sql,rows:q.all().map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,encode(v)])))};});
  return {userVersion:db.prepare('PRAGMA user_version').get(),applicationId:db.prepare('PRAGMA application_id').get(),tables};
}finally{db.close();}}
function clientRows(path){const db=new DatabaseSync(path,{readOnly:true});try{return db.prepare('SELECT * FROM contexts ORDER BY scope,context').all().map(r=>({...r,value:JSON.parse(r.value)}));}finally{db.close();}}
function durableFiles(root){return Object.fromEntries(readdirSync(root).sort().map(name=>[name,hash(readFileSync(join(root,name)))]));}
function assertOnlyReplacement(before,after,{oldToken,newToken,account,memoir,scope,request,receipt,start,end}){
  assert.deepEqual(after.userVersion,before.userVersion);assert.deepEqual(after.applicationId,before.applicationId);
  assert.deepEqual(after.tables.map(t=>[t.name,t.sql]),before.tables.map(t=>[t.name,t.sql]));
  for(const old of before.tables){
    const next=after.tables.find(t=>t.name===old.name);
    if(old.name==='records'){
      const rows=new Map(next.rows.map(r=>[r.id,r]));assert.equal(rows.size,old.rows.length+1);
      for(const prior of old.rows)assert.deepEqual(rows.get(prior.id),prior.id===hash(oldToken)?{...prior,state:'revoked'}:prior);
      assert.deepEqual(rows.get(hash(newToken)),{id:hash(newToken),kind:'credential',memoir,actor:'',parent:'',state:'active',data:JSON.stringify({account,...(scope?{memoirs:scope}:{})}),refs:null});
    }else if(old.name==='events'){
      assert.deepEqual(next.rows.slice(0,old.rows.length),old.rows);assert.equal(next.rows.length,old.rows.length+2);
      const last=BigInt(old.rows.at(-1).seq.integer);
      for(const [i,event] of next.rows.slice(-2).entries()){
        assert.ok(Date.parse(event.at)>=start&&Date.parse(event.at)<=end);
        assert.deepEqual(event,{seq:{integer:String(last+BigInt(i+1))},memoir,actor:'admin',audience:'account',subject:account,
          type:i?'credential_replaced':'credential_revoked',at:event.at,data:JSON.stringify(i?{}:{revoked:1}),refs:null});
      }
    }else if(old.name==='receipts'){
      const rows=new Map(next.rows.map(r=>[JSON.stringify([r.actor,r.key]),r]));assert.equal(rows.size,old.rows.length+1);
      for(const prior of old.rows)assert.deepEqual(rows.get(JSON.stringify([prior.actor,prior.key])),prior);
      assert.deepEqual(rows.get(JSON.stringify(['admin','local-access:replace-recovered-reader'])),{actor:'admin',key:'local-access:replace-recovered-reader',
        input:JSON.stringify(['access',hash(JSON.stringify(request))]),output:JSON.stringify(receipt),refs:null});
    }else assert.deepEqual(next,old);
  }
}
const results=[];
for(const variant of ['recovery','supersession']){
  const root=join(out,variant),installation=join(root,'installation'),database=join(installation,'instance.sqlite'),clientFile=join(root,'client','contexts.sqlite');
  const before=logical(database),oauthBefore=hash(readFileSync(join(installation,'oauth.sqlite'))),durableBefore=durableFiles(join(installation,'durable'));
  json(variant+'-database-before.json',before);
  const rows=clientRows(clientFile);assert.equal(rows.length,1);const row=rows[0],saved=row.value.output;
  assert.ok(saved);assert.equal(row.owner,null);assert.equal(row.scope,'fictional-installation');
  let backendCalls=0;
  const blocked=async()=>{backendCalls++;throw Error('FICTIONAL_BACKEND_MUST_NOT_BE_CALLED');};
  const client=new MemoirClient([{name:'workshop',backend:{contract:blocked,command:blocked,discover:blocked,authorize:blocked}}],{store:new ClientStateStore(clientFile,row.scope)});
  try{
    const resumed=await client.prepare({command:'startup',context:row.context});
    json(variant+'-client-first-result.json',resumed);
    assert.equal(resumed.delivery,saved.delivery);assert.equal(resumed.result.isError,saved.result.isError);
    assert.deepEqual(resumed.result.content.slice(0,-1),saved.result.content);
    assert.deepEqual(resumed.result.content.at(-1),{type:'text',text:'The previous complete result is being delivered again. The newly requested operation has not run.'});
    assert.equal(backendCalls,0);
    client.delivered(row.context+'/00000000-0000-0000-0000-000000000000');
    assert.deepEqual(clientRows(clientFile)[0].value.output,saved);
    const again=await client.prepare({command:'startup',context:row.context});assert.deepEqual(again,resumed);assert.equal(backendCalls,0);
    client.delivered(resumed.delivery);
    const accepted=clientRows(clientFile)[0].value;assert.equal(accepted.output,undefined);
    const expected=structuredClone(row.value);delete expected.output;
    expected.state.acknowledged=[...new Map([...expected.state.acknowledged,...saved.acknowledgments])];
    assert.deepEqual(accepted,expected);assert.equal(clientRows(clientFile)[0].owner,null);
    json(variant+'-client-recovery.json',{before:row.value,recovered:resumed,after:accepted,backendCalls,wrongAcknowledgmentPreserved:true});
  }finally{client.close();}
  assert.deepEqual(logical(database),before);
  const directory=join(installation,'access','interrupted-reader');
  assert.equal(existsSync(join(directory,'complete.json')),false);
  const bound=JSON.parse(readFileSync(join(directory,'request.json'),'utf8')),prepared=JSON.parse(readFileSync(join(directory,'prepared.json'),'utf8'));
  assert.equal(bound.request.operation,'grant');assert.deepEqual(bound,prepared.bound);
  json(variant+'-access-before.json',{bound,prepared});
  const first=changeLocalAccess(installation,'interrupted-reader',bound.request);
  assert.equal(first.state,'complete');assert.equal(first.credential,prepared.result.account);assert.equal(first.access,'active');
  assert.deepEqual(JSON.parse(readFileSync(join(directory,'connection.json'),'utf8')),prepared.connection);
  assert.equal(existsSync(join(directory,'complete.json')),true);assert.equal(existsSync(join(directory,'prepared.json')),false);
  assert.deepEqual(logical(database),before);
  const repeat=changeLocalAccess(installation,'interrupted-reader',bound.request);assert.deepEqual(repeat,first);assert.deepEqual(logical(database),before);
  const access={first,repeat};
  if(variant==='supersession'){
    const replacementRequest={operation:'replace',credential:first.credential,scope:bound.request.scope,endpoint:bound.request.endpoint,connection:bound.request.connection},start=Date.now();
    const replacement=changeLocalAccess(installation,'replace-recovered-reader',replacementRequest),end=Date.now();
    const replaced=logical(database),oldRetry=changeLocalAccess(installation,'interrupted-reader',bound.request);
    assert.equal(oldRetry.access,'superseded');assert.equal(oldRetry.credential,first.credential);assert.deepEqual(logical(database),replaced);
    const current=JSON.parse(readFileSync(replacement.connection,'utf8'));
    const receipt=JSON.parse(readFileSync(join(replacement.directory,'complete.json'),'utf8'));
    assert.deepEqual(Object.keys(receipt).sort(),['operation','memoir','account','permission','revoked','requestHash','preparedHash','connectionHash'].sort());
    assert.equal(receipt.operation,'replace');assert.equal(receipt.account,first.credential);assert.equal(receipt.memoir,first.memoir);assert.equal(receipt.permission,'ordinary');assert.equal(receipt.revoked,1);
    assert.equal(receipt.requestHash,hash(readFileSync(join(replacement.directory,'request.json'))));assert.equal(receipt.connectionHash,hash(readFileSync(replacement.connection)));assert.match(receipt.preparedHash,/^[a-f0-9]{64}$/);
    assertOnlyReplacement(before,replaced,{oldToken:prepared.connection.token,newToken:current.token,account:first.credential,memoir:first.memoir,scope:bound.request.scope,request:replacementRequest,receipt,start,end});
    const e=new Engine(database);try{
      assert.throws(()=>e.accountCredential(prepared.connection.token),error=>error.code==='unavailable');
      const account=e.accountCredential(current.token);assert.equal(account.id,first.credential);
      assert.equal(e.store.get(scenario.pending.task).state,'running');
    }finally{e.close();}
    access.replacement=replacement;access.oldRetry=oldRetry;
    access.exactChangeSet={recordsChanged:1,recordsAdded:1,eventsAdded:2,receiptsAdded:1,allOtherRowsAndHeadersUnchanged:true};
  }
  assert.equal(hash(readFileSync(join(installation,'oauth.sqlite'))),oauthBefore);
  assert.deepEqual(durableFiles(join(installation,'durable')),durableBefore);
  const after=logical(database);json(variant+'-database-after.json',after);json(variant+'-access-recovery.json',access);
  const pendingBefore=before.tables.find(t=>t.name==='records').rows.filter(r=>[scenario.pending.task,scenario.pending.run].includes(r.id)||r.kind==='model-input');
  const pendingAfter=after.tables.find(t=>t.name==='records').rows.filter(r=>[scenario.pending.task,scenario.pending.run].includes(r.id)||r.kind==='model-input');
  assert.deepEqual(pendingAfter,pendingBefore);
  results.push({variant,backendCalls,clientOutputRecovered:true,wrongAcknowledgmentPreserved:true,accessCompleted:true,accessRetryExact:true,
    supersededRetryPreservesReplacement:variant==='supersession',databaseUnchanged:variant==='recovery',oauthFileUnchanged:true,durableFilesUnchanged:true,
    pendingTaskAndRunnerUnchanged:true,modelInputsUnchanged:true,workerStarted:false});
}
json('recovery-results.json',{format:'memoir-fictional-duty-recovery-1',results,conversionReady:false,
  boundary:'Copied client output and same-key private access delivery only. No worker, listener, configured endpoint, OAuth login or provider invoked. Runner absolute paths remain original and must not be followed.'});
console.log(JSON.stringify({results,conversionReady:false}));
