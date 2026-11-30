import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,cpSync,chmodSync,renameSync,realpathSync,readFileSync,readdirSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import type {Server} from 'node:http';
import {generateKeyPairSync} from 'node:crypto';
import {createUnitEngine,openUnitEngine,createUnitService,UnitCatalog,fenceUnitSource,holdUnitForRestore,unitHostDirectory} from '../src/unit.ts';
import {Engine} from '../src/engine/core.ts';
import {Store,row} from '../src/store.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {bindUnitPlacementAuthority} from '../src/unit-handover.ts';

const key=()=>crypto.randomUUID();
const root=()=>mkdtempSync(join(realpathSync(tmpdir()),'memoir-placement-adversarial-'));
const text=(r:any)=>r.content.map((c:any)=>c.text??'').join('\n');
const okay=(r:any)=>{assert.equal(r.isError,undefined,text(r));return r;};
const close=(server:Server)=>new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
const placementInput=(a:ReturnType<typeof createUnitEngine>,operation:string)=>({memoir:a.unit.memoir,generation:a.unit.generation,operation});
function snapshot(db:DatabaseSync){
  const result:Record<string,unknown[]>={};
  for(const row of db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()){
    const name=String(row.name);assert.match(name,/^[a-z_]+$/);
    result[name]=db.prepare(`SELECT * FROM ${name}`).all().sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  return result;
}
function rawMutation(db:DatabaseSync,memoir:string){db.prepare("INSERT INTO records VALUES('forbidden-raw','source',?,'','','active','{}',NULL)").run(memoir);}
function privateHostText(path:string):string{
  return readdirSync(path,{withFileTypes:true}).map(entry=>entry.isDirectory()?privateHostText(join(path,entry.name)):readFileSync(join(path,entry.name),'utf8')).join('\n');
}

test('independent placement restart preserves actual HTTP intake, credentials, private evidence and sibling state',async()=>{
  const directory=root(),source=join(directory,'source');
  const a=createUnitEngine(source,'Workshop',key()),sibling=createUnitEngine(join(directory,'sibling'),'Unrelated C',key());
  let engine=a.engine,server:Server|undefined,client:MemoirClient|undefined,engineClosed=false;
  try{
    const owner=engine.createCredential(a.unit.memoir,'Fictional owner','owner'),member=engine.createCredential(a.unit.memoir,'Fictional participant');
    const retired=engine.createCredential(a.unit.memoir,'Fictional revoked participant');
    const privateText='Fictional private editor evidence, retained under its original audience.';
    // Deliberately seeded private record, not a claim of editor-model work.
    engine.store.put(row('source','private-evidence',a.unit.editor.scope,{content:privateText},'editor'));
    engine.store.event(a.unit.editor.scope,'editor','private','private-evidence','fixture_evidence',{text:privateText},engine.now());
    server=createMemoryService(engine);server.listen(0,'127.0.0.1');await once(server,'listening');
    client=new MemoirClient([{name:'workshop',backend:new HttpCommandBackend(`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,member.token)}]);
    const started=okay(await client.call({command:'startup'})),context=/Context ID: (c-[a-z0-9]+)/.exec(text(started))![1];
    const excerpt='The fictional calibration dial is blue.',contribution='Remember the fictional calibration dial is blue for future checks.';
    okay(await client.call({command:'source',context,arguments:{memoir:'workshop',title:'Fictional calibration',excerpt}}));
    okay(await client.call({command:'contribute',context,arguments:{memoir:'workshop',text:contribution,sources:[1]}}));
    const sent=okay(await client.call({command:'send',context,arguments:{memoir:'workshop'}}));
    const pending=engine.store.list('batch',{memoir:a.unit.memoir,state:'pending'});assert.equal(pending.length,1);
    const batch=pending[0],author=engine.store.get(batch.parent)!;
    assert.ok(text(sent).includes(batch.id));assert.equal(batch.actor,member.credential);
    assert.equal(batch.data.kind,'report');assert.equal(batch.data.context,author.id);
    assert.equal(author.kind,'session');assert.equal(author.actor,member.credential);assert.equal(author.memoir,a.unit.memoir);assert.equal(author.data.role,'external');
    assert.deepEqual(batch.data.items,[{item:1,kind:'report',text:contribution,pages:[],sources:[batch.data.sources[0]]}]);
    assert.equal(batch.data.task,undefined);assert.equal(batch.data.reply,undefined);assert.deepEqual(batch.data.confirmations,{});
    const sources=batch.data.sources.map((id:string)=>engine.store.get(id)!);
    assert.equal(sources.length,2);assert.deepEqual(sources.map((s:any)=>s.data.content),[excerpt,contribution]);
    assert.equal(sources[0].data.description,'Fictional calibration');assert.match(sources[1].data.description,/^AI testimony: report item 1 /);
    for(const source of sources){assert.equal(source.kind,'report-source');assert.equal(source.parent,batch.id);assert.equal(source.memoir,a.unit.memoir);assert.equal(source.actor,member.credential);}
    assert.equal(engine.store.get('private-evidence')!.memoir,a.unit.editor.scope);
    assert.equal(engine.store.get('private-evidence')!.data.content,privateText);
    assert.equal(batch.data.sources.includes('private-evidence'),false);
    const privateRead=await client.call({command:'read',context,arguments:{memoir:'workshop-editor-memory',page:'index'}});
    assert.equal(privateRead.isError,true);assert.doesNotMatch(text(privateRead),/Fictional private editor evidence/);
    const replacement=engine.replaceCredentialSecret(member.credential,null);engine.revokeCredential(retired.credential);
    assert.throws(()=>engine.connectionAccess(member.token));assert.throws(()=>engine.connectionAccess(retired.token));
    const before=snapshot(engine.store.db),siblingBefore=snapshot(sibling.engine.store.db);
    client.close();client=undefined;await close(server);server=undefined;engine.close();engineClosed=true;
    const catalog=new UnitCatalog(directory);catalog.register(a.unit.memoir,source);engine=catalog.open(a.unit.memoir);engineClosed=false;
    assert.deepEqual(snapshot(engine.store.db),before);
    assert.equal(engine.connectionAccess(replacement.token).permission,'ordinary');assert.equal(engine.connectionAccess(owner.token).permission,'owner');
    assert.throws(()=>engine.connectionAccess(member.token));assert.throws(()=>engine.connectionAccess(retired.token));
    const host=privateHostText(unitHostDirectory(source));
    for(const secret of [privateText,owner.token,member.token,replacement.token,retired.token,'The fictional calibration dial is blue.'])assert.equal(host.includes(secret),false);
    const hold=placementInput(a,'reviewed-restore');
    holdUnitForRestore(source,{...hold,processesStopped:true});
    assert.throws(()=>engine.fund(a.unit.memoir,1,key()),{code:'unit_fenced'});
    assert.throws(()=>rawMutation(engine.store.db,a.unit.memoir));
    assert.deepEqual(snapshot(engine.store.db),before,'host-only restore hold preserves all content and intake');
    assert.equal(engine.store.list('incident').length,0);
    assert.deepEqual(snapshot(sibling.engine.store.db),siblingBefore);sibling.engine.fund(sibling.unit.memoir,1,key());
  }finally{client?.close();if(server)await close(server);if(!engineClosed)engine.close();sibling.engine.close();rmSync(directory,{recursive:true,force:true});}
});

test('independent pre-fence copy cannot open elsewhere or resume at its original path after fencing',()=>{
  const directory=root(),source=join(directory,'source'),backup=join(directory,'earlier-copy'),operation=key();
  const a=createUnitEngine(source,'Fictional source',operation);a.engine.close();cpSync(source,backup,{recursive:true});chmodSync(backup,0o700);
  try{
    assert.throws(()=>openUnitEngine(backup),{code:'unit_fenced'});
    assert.throws(()=>openUnitEngine(backup,{readOnly:true}),{code:'unit_fenced'});
    assert.throws(()=>createUnitService(backup),{code:'unit_fenced'});
    assert.throws(()=>new Engine(join(backup,'unit.sqlite'),undefined,{unit:a.unit}),{code:'unit_fenced'});
    assert.throws(()=>new Store(join(backup,'unit.sqlite'),{unit:a.unit}),{code:'unit_fenced'});
    const catalog=new UnitCatalog(directory);assert.throws(()=>catalog.register(a.unit.memoir,backup));
    fenceUnitSource(source,placementInput(a,'move-source'));
    renameSync(source,join(directory,'fenced-original'));cpSync(backup,source,{recursive:true});chmodSync(source,0o700);
    assert.throws(()=>openUnitEngine(source),{code:'unit_fenced'});
    assert.throws(()=>openUnitEngine(source,{readOnly:true}),{code:'unit_fenced'});
    assert.throws(()=>createUnitEngine(source,'Fictional source',operation),{code:'unit_fenced'});
    assert.throws(()=>new Engine(join(source,'unit.sqlite'),undefined,{unit:a.unit}),{code:'unit_fenced'});
    const privateKey=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
    assert.throws(()=>bindUnitPlacementAuthority(source,{memoir:a.unit.memoir,generation:1,privateKey}),{code:'unit_fenced'});
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('independent catalog loss and fresh anchor replacement hold existing handles and ordinary services',async()=>{
  const directory=root(),source=join(directory,'source'),a=createUnitEngine(source,'Fictional source',key());
  const engine=a.engine,credential=engine.createCredential(a.unit.memoir,'Fictional participant');
  const server=createMemoryService(engine);server.listen(0,'127.0.0.1');await once(server,'listening');
  const before=snapshot(engine.store.db),host=unitHostDirectory(source);
  let fresh:ReturnType<typeof createUnitEngine>|undefined;
  try{
    renameSync(host,host+'.retained');
    assert.throws(()=>openUnitEngine(source),{code:'unit_fenced'});assert.equal(existsSync(host),false,'ordinary open must not recreate catalog');
    assert.throws(()=>engine.fund(a.unit.memoir,1,key()),{code:'unit_fenced'});
    assert.throws(()=>rawMutation(engine.store.db,a.unit.memoir));
    const response=await fetch(`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,{method:'POST',headers:{authorization:`Bearer ${credential.token}`,'content-type':'application/json'},body:JSON.stringify({operation:'contract'})});
    assert.equal(response.status,503);assert.equal((await response.json() as any).error,'unit_fenced');
    assert.equal(engine.store.list('incident').length,0);assert.deepEqual(snapshot(engine.store.db),before);
    fresh=createUnitEngine(join(directory,'fresh'),'Fictional new identity',key());fresh.engine.fund(fresh.unit.memoir,1,key());
    assert.throws(()=>openUnitEngine(source),{code:'unit_fenced'},'new catalog at same pathname cannot authorize old anchor');
    assert.throws(()=>engine.fund(a.unit.memoir,1,key()),{code:'unit_fenced'});
    assert.throws(()=>rawMutation(engine.store.db,a.unit.memoir));
    assert.deepEqual(snapshot(engine.store.db),before);
  }finally{await close(server);engine.close();fresh?.engine.close();rmSync(directory,{recursive:true,force:true});}
});

test('independent restore hold binds exact inputs and is not a release or new handover authority',()=>{
  const directory=root(),source=join(directory,'source'),a=createUnitEngine(source,'Fictional source',key());
  const input={...placementInput(a,'restore-checked'),processesStopped:true as const};
  try{
    const before=snapshot(a.engine.store.db),result=holdUnitForRestore(source,input);
    assert.deepEqual(holdUnitForRestore(source,input),result);
    assert.throws(()=>holdUnitForRestore(source,{...input,operation:'different'}));
    assert.throws(()=>holdUnitForRestore(source,{...input,generation:2}));
    assert.throws(()=>holdUnitForRestore(source,{...input,processesStopped:false as never}));
    assert.throws(()=>fenceUnitSource(source,placementInput(a,'different-handover')));
    assert.throws(()=>openUnitEngine(source),{code:'unit_fenced'});
    assert.deepEqual(snapshot(a.engine.store.db),before);assert.equal(a.engine.store.list('incident').length,0);
  }finally{a.engine.close();rmSync(directory,{recursive:true,force:true});}
});

test('independent interruption after host hold and before database fence stays held and resumes exact fence',t=>{
  const directory=root(),source=join(directory,'source'),a=createUnitEngine(source,'Fictional source',key());
  const input=placementInput(a,'interrupted-fence'),original=DatabaseSync.prototype.prepare;
  let injected=false;
  const patched=t.mock.method(DatabaseSync.prototype,'prepare',function(this:DatabaseSync,sql:string){
    if(!injected&&sql.includes("UPDATE config SET value=? WHERE key='unit-placement'")){injected=true;throw Error('fictional fence write interruption');}
    return original.call(this,sql);
  });
  try{
    assert.throws(()=>fenceUnitSource(source,input),/fictional fence write interruption/);assert.equal(injected,true);patched.mock.restore();
    const placement=()=>JSON.parse(String(a.engine.store.db.prepare("SELECT value FROM config WHERE key='unit-placement'").get()!.value));
    assert.equal(placement().lifecycle,'active','failed unit transaction is rolled back');
    assert.throws(()=>openUnitEngine(source),{code:'unit_fenced'});
    assert.throws(()=>a.engine.fund(a.unit.memoir,1,key()),{code:'unit_fenced'});
    assert.throws(()=>rawMutation(a.engine.store.db,a.unit.memoir));
    const completed=fenceUnitSource(source,input);assert.equal(completed.lifecycle,'fenced');assert.equal(placement().lifecycle,'fenced');
    assert.deepEqual(fenceUnitSource(source,input),completed);
    assert.equal(a.engine.store.list('incident').length,0);
  }finally{patched.mock.restore();a.engine.close();rmSync(directory,{recursive:true,force:true});}
});
