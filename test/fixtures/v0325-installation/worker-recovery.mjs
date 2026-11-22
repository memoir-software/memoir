/** Current candidate code on copied authentic legacy state, never the original. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
const [source,out]=process.argv.slice(2),load=p=>import(pathToFileURL(join(source,p)).href);
const {Engine}=await load('src/engine/core.ts');
const {scriptedExecutor}=await load('test/fixtures/local-processing-script.ts');
const {validateModelInputs}=await load('src/model-input.ts');
const {citations,renderPage}=await load('src/pages.ts');
const hash=b=>createHash('sha256').update(b).digest('hex');
const json=(name,value)=>writeFileSync(join(out,name),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
const original=JSON.parse(readFileSync(join(out,'original-binding.json'),'utf8')),scenario=original.scenario;
const installation=join(out,'recovery','installation'),database=join(installation,'instance.sqlite');
const encode=v=>typeof v==='bigint'?{integer:String(v)}:ArrayBuffer.isView(v)?{blob:Buffer.from(v.buffer,v.byteOffset,v.byteLength).toString('hex')}:v;
function logical(){const db=new DatabaseSync(database,{readOnly:true});try{
  return db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(({name,sql})=>{
    const q=db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'"');q.setReadBigInts(true);
    return {name,sql,rows:q.all().map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,encode(v)])))};
  });
}finally{db.close();}}
const before=logical();json('worker-database-before.json',before);
const collateral=['client/contexts.sqlite','client/memoirs.json','client/oauth-result.json','host/processing.json','host/runtime.json','installation/oauth.sqlite'];
const collateralBefore=Object.fromEntries(collateral.map(p=>[p,hash(readFileSync(join(out,'recovery',p)))]));
const e=new Engine(database);let report;
try{
  assert.deepEqual(logical(),before);validateModelInputs(e.store.db);
  const task=e.store.get(scenario.pending.task),run=e.store.get(scenario.pending.run),session=e.store.get(task.data.activeSession),batch=e.store.get(task.data.batch);
  assert.equal(task.state,'running');assert.equal(run.state,'running');assert.equal(run.parent,task.id);assert.equal(run.data.session,session.id);
  assert.equal(run.data.owner,null);assert.equal(run.data.durable.format,'pi-durable-1.2.0');
  const root=join(installation,'durable'),file=join(root,run.id+'.sqlite');
  assert.ok(existsSync(file));assert.notEqual(resolve(file),resolve(run.data.durable.file));
  assert.equal(resolve(run.data.durable.file).startsWith(original.path+'/'),true);
  const durableBefore=Object.fromEntries(readdirSync(root).map(n=>[n,hash(readFileSync(join(root,n)))]));
  const index=e.store.get(scenario.info.index),oldBody=index.data.body;
  const day=e.now().slice(0,10),usageId=`page-day:${index.id}:${day}`,usage=e.store.get(usageId),budget=e.store.get(`budget:${task.memoir}`);
  assert.ok(usage);assert.equal(e.store.get(`read-day:${index.id}:${session.id}:${day}`),undefined);
  assert.equal(batch.data.items.length,1);assert.equal(batch.data.items[0].text,'The fictional workshop requires a blue receiving label.');assert.equal(batch.data.sources.length,2);
  const sourceRows=batch.data.sources.map(id=>e.store.get(id));
  for(const retained of sourceRows)assert.equal(retained.data.content,batch.data.items[0].text);
  const witness=sourceRows.filter(r=>r.data.description==='Fictional installation witness');assert.equal(witness.length,1);
  assert.equal(sourceRows.filter(r=>r.data.description.startsWith('AI testimony: memory item ')).length,1);
  const blueSource=witness[0].id,body=oldBody+'\n\nThe fictional workshop requires a blue receiving label.[^recovered-label]\n\n[^recovered-label]: '+blueSource;
  const priorSources=[...citations(oldBody).values()];
  json('worker-plan.json',{task:task.id,run:run.id,session:session.id,batch:batch.id,originalDurableProvenance:run.data.durable.file,actualCandidateFile:file,durableBefore,
    source:blueSource,priorSources,script:'Existing scriptedExecutor reads required preparation, batch, all sources, drafts preserved old body plus the original blue-label statement, reviews, commits, confirms item, finishes.',
    changedInference:'The original partial durableScript ended before its next read. This separately specified scripted continuation starts its script-0 sequence in the retained conversation; it is not a claim about the original script completing its batch.',
    originalTeachingRetained:true,conversion:false});
  const result=await scriptedExecutor({memoryBody:()=>body})(e,task.id,{maxCalls:100,contextCeiling:100000,charge:()=>1,durable:{storageDir:root,lostRequestCharge:1}});
  json('worker-run-result.json',result);
  assert.equal(result.state,'finished');assert.equal(result.run,run.id);assert.equal(result.task,task.id);
  const done=e.store.get(task.id),finishedRun=e.store.get(run.id),finishedBatch=e.store.get(batch.id),page=e.store.get(index.id);
  assert.equal(done.state,'finished');assert.equal(done.data.outcome,'success');assert.equal(finishedRun.state,'finished');assert.equal(finishedRun.data.session,session.id);
  assert.equal(finishedBatch.state,'replied');assert.equal(finishedBatch.data.reply.task,task.id);assert.equal(finishedBatch.data.reply.outcome,'success');
  assert.equal(finishedBatch.data.confirmations[batch.data.items[0].item].result,'saved');
  assert.equal(finishedRun.data.resumes,(run.data.resumes??0)+1);assert.equal(finishedRun.data.owner,null);
  assert.equal(e.now().slice(0,10),day);
  assert.deepEqual(e.store.get(usageId),{...usage,data:{...usage.data,internalReads:usage.data.internalReads+1,internalContexts:usage.data.internalContexts+1,edits:usage.data.edits+1}});
  assert.equal(done.data.spent-task.data.spent,result.calls-run.data.calls);
  assert.equal(budget.data.balance-e.store.get(budget.id).data.balance,result.calls-run.data.calls);
  assert.equal(e.store.list('session',{parent:task.id}).length,1);
  assert.equal(page.data.body,body);assert.equal(citations(page.data.body).get('recovered-label'),blueSource);
  for(const source of priorSources)assert.ok([...citations(page.data.body).values()].includes(source));
  assert.equal(existsSync(file),false);assert.equal(existsSync(file+'-wal'),false);assert.equal(existsSync(file+'-shm'),false);
  validateModelInputs(e.store.db);
  const after=logical();json('worker-database-after.json',after);
  assert.deepEqual(after.map(t=>[t.name,t.sql]),before.map(t=>[t.name,t.sql]));
  const table=(tables,name)=>tables.find(t=>t.name===name).rows;
  const oldEvents=table(before,'events'),newEvents=table(after,'events');assert.deepEqual(newEvents.slice(0,oldEvents.length),oldEvents);
  assert.equal(newEvents.slice(oldEvents.length).filter(r=>r.type==='reply'&&r.subject===task.id).length,1);
  const oldReceipts=table(before,'receipts'),newReceipts=new Map(table(after,'receipts').map(r=>[JSON.stringify([r.actor,r.key]),r]));
  for(const r of oldReceipts)assert.deepEqual(newReceipts.get(JSON.stringify([r.actor,r.key])),r);
  const oldRecords=table(before,'records'),newRecords=new Map(table(after,'records').map(r=>[r.id,r]));
  const mayChange=new Set([task.id,run.id,session.id,batch.id,index.id,budget.id,usageId]);
  const changes=[];
  for(const r of oldRecords){const next=newRecords.get(r.id);assert.ok(next,'Retained record disappeared: '+r.kind);
    if(JSON.stringify(next)!==JSON.stringify(r)){assert.ok(mayChange.has(r.id),'Unexpected existing record change: '+r.kind+' '+r.id);changes.push({id:r.id,kind:r.kind,before:r,after:next});}}
  for(const name of ['content','config','content_pack','history_order']){
    const old=before.find(t=>t.name===name);if(!old)continue;
    const next=table(after,name);
    // These tables may grow, but their existing retained objects stay exact.
    const encoded=new Set(next.map(r=>JSON.stringify(r)));for(const r of old.rows)assert.ok(encoded.has(JSON.stringify(r)),name+' retained row disappeared');
  }
  const oldCredits=table(before,'credits'),newCredits=table(after,'credits');
  for(const prior of oldCredits)if(prior.session!==session.id&&!prior.session.startsWith(session.id+':'))assert.ok(newCredits.some(r=>JSON.stringify(r)===JSON.stringify(prior)),'Another context credit changed');
  const creditChanges=oldCredits.filter(r=>!newCredits.some(p=>JSON.stringify(p)===JSON.stringify(r)));
  for(const changed of creditChanges)assert.equal(changed.session,session.id);
  const additions=table(after,'records').filter(r=>!oldRecords.some(p=>p.id===r.id)).map(r=>({id:r.id,kind:r.kind,memoir:r.memoir}));
  assert.equal(additions.filter(r=>r.kind==='publication').length,1);
  json('worker-exact-record-changes.json',{changes,additions,eventAdditions:newEvents.slice(oldEvents.length),receiptAdditions:[...newReceipts.values()].filter(r=>!oldReceipts.some(p=>p.actor===r.actor&&p.key===r.key)),creditChanges,
    creditsAfter:newCredits.filter(r=>r.session===session.id||r.session.startsWith(session.id+':'))});
  report={sameTask:true,sameRun:true,sameSession:true,retainedEvents:oldEvents.length,retainedReceipts:oldReceipts.length,
    retainedModelInputs:oldRecords.filter(r=>r.kind==='model-input').length,newModelInputs:additions.filter(r=>r.kind==='model-input').length,
    existingRecordChanges:changes.map(r=>({id:r.id,kind:r.kind})),newRecordKinds:Object.fromEntries([...new Set(additions.map(r=>r.kind))].map(k=>[k,additions.filter(r=>r.kind===k).length])),
    result,task:done,batch:finishedBatch,runner:finishedRun,source:blueSource,pageBodyHash:hash(page.data.body),originalTeachingUnchanged:true};
  // Fresh ordinary observer uses the existing credential. This is separate
  // subsequent work; capture it after preservation comparison.
  const credential=JSON.parse(readFileSync(join(installation,'access','reader','connection.json'),'utf8'));
  const fresh=e.contexts.open(credential.token,randomUUID()),reads=[];
  for(const target of [fresh.entry,index.id])for(const required of e.preparationStatus(fresh.token,target))if(!required.delivered){const result=e.read(fresh.token,required.id);reads.push({page:required.id,result});assert.equal(result.status,'delivered');}
  const delivered=e.read(fresh.token,index.id);assert.equal(delivered.status,'delivered');
  assert.equal(delivered.markdown,renderPage(page.data,true));
  const cited=e.sourceReadReference(fresh.token,index.id,'recovered-label',delivered.revision);
  assert.equal(cited.source.id,blueSource);assert.equal(cited.source.content,batch.data.items[0].text);assert.equal(cited.source.description,'Fictional installation witness');
  json('worker-fresh-reader.json',{context:fresh,reads,delivered,cited});
  const ownerCredential=JSON.parse(readFileSync(join(installation,'connection.json'),'utf8')).credential;
  const owner=e.contexts.open(ownerCredential,randomUUID()),reply=e.batches.wait(owner.token,batch.id);
  assert.equal(reply.reply,finishedBatch.data.reply.text);json('worker-owner-batch-reply.json',{context:owner,reply});
  assert.deepEqual(e.store.get(scenario.privateSave.task).state,'finished');
}finally{e.close();}
for(const [p,value] of Object.entries(collateralBefore))assert.equal(hash(readFileSync(join(out,'recovery',p))),value);
json('worker-recovery-results.json',{format:'memoir-candidate-worker-recovery-1',...report,collateralFilesUnchanged:true,
  boundary:'One original worker resumed and completed under corrected candidate code on a new copied installation. Original client unsent memory remains unsent; no full drain, host authority, v0.4 conversion or usable installation restoration is claimed.',conversionReady:false});
console.log(JSON.stringify({workerCompleted:true,sameTask:true,sameRun:true,sameSession:true,conversionReady:false}));
