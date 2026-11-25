import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,writeFileSync,readFileSync,readdirSync,statSync,symlinkSync,mkdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import workerThreads,{type WorkerOptions} from 'node:worker_threads';
import {syncBuiltinESMExports} from 'node:module';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Engine} from '../src/engine/core.ts';
import {row,id,digest} from '../src/store.ts';
import {contentRevision} from '../src/pages.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {commandsClient} from './direct-client.ts';
import {exportReadable,reserveExport,writeReadableExport} from '../src/readable-export.ts';
import {setup,worker,prepare,markdown,seedRequires,source as admit,sendReport,fixtureScribe} from './helpers.ts';
const key=()=>crypto.randomUUID();
const deliveryContext='Delivery preparation records the conditions a supplier gave the fictional workshop, so volunteers can distinguish a stated deadline from their own expectations about an arrival. The original testimony remains the authority for that condition; this page does not confirm a shipment, appoint a recipient or promise that the supplier will arrive at a particular time. Readers planning the work can follow its citation to inspect the exact supplied words. Earlier wording remains useful when checking what volunteers understood before later planning changes, and a reused page name must not redirect that earlier account to a different identity.';
const workshopContext='The fictional workshop keeps shared preparation guidance so volunteers can find the arrangements that affect their work. Delivery instructions describe a supplier’s stated constraint, while the separate guidance page supplies additional context that a reader may choose to explore. This index explains those routes without turning one source’s deadline into a general operating policy or an arrival promise. As the workshop record develops, readers should be able to distinguish current planning from earlier instructions and inspect the evidence behind each account. The retained history preserves that distinction when pages change or their names are reused.';
export function exportFixture(){
  const native=setup(undefined,{title:'Fictional workshop',systemPages:loadSystem()}),{e,m,unit}=native,dir=native.root,database=native.path,a=native.a,b=e.createAccount(m.memoir,'Bob');
  const session=e.contexts.open(a.token,key());prepare(e,session.token,session.entry);prepare(e,session.token,m.index);
  const separate=setup(undefined,{title:'PRIVATE FOREIGN TITLE'}),foreign=separate.m;separate.e.close();
  const connected={memoir:m.memoir,index:id('p')};e.store.put(row('page',connected.index,m.memoir,{...e.page(m.index),id:connected.index,title:'Shared delivery guidance',name:'shared-guidance',parent:m.index,body:'Shared delivery guidance preserves optional context.',links:[],requires:[]}));
  const parent=e.store.get(m.index)!;parent.data.links.push({target:connected.index,door:false});parent.data.body+='\n\n[[shared-guidance]] supplies optional context.';parent.data.revision=contentRevision(parent.data);e.store.put(parent);
  e.store.put(row('revision',id('rev'),m.memoir,{page:e.page(connected.index),reason:'fictional-guidance'},'',connected.index));
  const sourceText='The supplier requires delivery by 17:00.\n\n'+('é 日本語 — exact repeated evidence.\n'.repeat(9000))+'```\nEnd of whole source.\n';
  const source=admit(e,session.token,'Fictional supplier testimony',sourceText);
  admit(e,session.token,'Editor private','PRIVATE EDITOR TEXT',m.editor);
  const bs=e.contexts.open(b.token,key());prepare(e,bs.token,bs.entry);prepare(e,bs.token,m.index);
  const held=e.unsent.add(bs.token,m.memoir,{kind:'report',text:'PRIVATE BOB CORRESPONDENCE'},key());
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);prepare(e,w.token,connected.index);e.prepareEdit(w.token,m.index);e.sourceRead(w.token,source);
  const delivery=e.draft(w.token,null,markdown('Delivery',deliveryContext+'\n\nFinish deliveries by 17:00.[^1]\n\n[^1]: '+source),key()).page;
  e.draft(w.token,m.index,markdown('Index',workshopContext+'\n\n[[delivery]] explains the deadline.\n[[shared-guidance]] supplies optional context.'),key());
  for(const page of [m.index,delivery])e.prepareEdit(w.token,page);const publication=e.publish(w.token,e.review(w.token,'Save supplier deadline','Keep the complete supplier source.',[source],key()).token,key()).publication;
  e.tasks.finish(w.token,'success','Saved the supplier deadline.',key());
  seedRequires(e,delivery,[connected.index]);
  // Scripted later historical state: a retired identity and a new page reuse its
  // name. Source tests elsewhere exercise retirement's worker/reviewer process.
  e.store.transaction(()=>{
    const old=e.store.get(delivery)!;old.state='retired';e.store.put(old);
    e.store.put(row('revision',id('rev'),m.memoir,{page:old.data,reason:'fictional-retirement',retired:true},'',delivery));
    const replacement={...old.data,id:id('p'),body:'Delivery planning now refers to the retained old instructions.\n\n→ [[delivery]] is the retired identity.',links:[{target:delivery,door:true}],requires:[],revision:'fictional-replacement',updated:'2026-10-10T12:00:00Z'};
    e.store.put(row('page',replacement.id,m.memoir,replacement));e.store.put(row('revision',id('rev'),m.memoir,{page:replacement,reason:'fictional-replacement'},'',replacement.id));
    const index=e.store.get(m.index)!;index.data.body='Workshop setup retains current and earlier delivery guidance.\n\n[[delivery]] describes current planning.\n[[shared-guidance]] supplies optional context.';index.data.links=[{target:replacement.id,door:false},{target:connected.index,door:false}];index.data.revision='fictional-index-update';e.store.put(index);e.store.put(row('revision',id('rev'),m.memoir,{page:index.data,reason:'fictional-replacement'},'',m.index));
    e.store.event(m.memoir,w.task,'private',w.task,'usage',{call:'retained-call',amount:7},'2026-10-10');
    e.store.event(m.memoir,w.task,'private',w.task,'inference_failure',{call:'failed-call',error:'PRIVATE HOST DIAGNOSTIC'},'2026-10-10');
    e.store.event(m.memoir,b.account,'memoir','external-task','processing_paused',{secret:'PRIVATE EXTERNAL TASK'},'2026-10-10');
  });
  return {dir,database,e,m,a,b,unit,session,foreign,connected,source,sourceText,held,delivery,publication,task:w.task};
}
test('snapshot permissions, whole sources, safe publications and complete scribe events without reading credit',()=>{
  const f=exportFixture();try{
    const before={credits:f.e.store.db.prepare('SELECT * FROM credits').all(),sessions:f.e.store.list('session'),events:f.e.store.db.prepare('SELECT COUNT(*) AS n FROM events').get()};
    const out=f.e.exportForAccount(f.a.token);
    const raw=JSON.stringify(out);
    assert.doesNotMatch(raw,/PRIVATE FOREIGN TITLE|PRIVATE EDITOR TEXT|PRIVATE BOB CORRESPONDENCE|PRIVATE HOST DIAGNOSTIC|PRIVATE EXTERNAL TASK/);
    assert.ok(!raw.includes(f.foreign.index));assert.ok(!raw.includes(`${f.m.memoir}:${f.connected.memoir}`));assert.ok(!raw.includes(f.a.token));assert.ok(!raw.includes(f.b.token));
    assert.equal(out.sources.find(s=>s.id===f.source)!.data.content,f.sourceText);
    assert.ok(out.events.some(e=>e.type==='usage'));assert.ok(out.events.some(e=>e.type==='inference_failure'));
    assert.equal(out.publications[0].data.publication,f.publication);assert.ok(!('grants' in out.publications[0].data));
    assert.deepEqual({credits:f.e.store.db.prepare('SELECT * FROM credits').all(),sessions:f.e.store.list('session'),events:f.e.store.db.prepare('SELECT COUNT(*) AS n FROM events').get()},before);
    for(const denied of [f.foreign.memoir,'unknown',f.m.editor])assert.throws(()=>f.e.exportForAccount(f.a.token,denied),/unavailable/);
    const guide=f.e.store.get(f.connected.index)!;guide.state='retired';f.e.store.put(guide);f.e.store.put(row('revision',id('rev'),f.m.memoir,{page:guide.data,reason:'fictional-retirement',retired:true},'',guide.id));
    const restricted=f.e.exportForAccount(f.a.token);assert.ok(restricted.navigation.views.some(v=>v.page.id===f.connected.index),'retained historical local guidance stays inspectable');
    assert.ok(!restricted.navigation.current.some(k=>restricted.navigation.views.find(v=>v.key===k)!.page.id===f.connected.index));
    const cred=f.e.store.get(digest(f.a.token))!;cred.state='revoked';f.e.store.put(cred);assert.throws(()=>f.e.exportForAccount(f.a.token),/unavailable/);
  }finally{f.e.close();}
});
test('remote command makes a complete private navigable batch with exact source bytes and stable connected history',async()=>{
  const f=exportFixture(),server=createMemoryService(f.e);server.listen(0,'127.0.0.1');await once(server,'listening');try{
    const connection=join(f.dir,'remote.json');writeFileSync(connection,JSON.stringify({endpoint:`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,credential:f.a.token}),{mode:0o600});
    const dest=join(f.dir,'export');const result=await exportReadable(connection,dest);assert.equal(result.memoir,f.m.memoir);
    assert.equal(statSync(dest).mode&0o777,0o700);
    const files=readdirSync(dest),snapshot=JSON.parse(readFileSync(join(dest,'Snapshot.json'),'utf8'));
    for(const name of files)assert.equal(statSync(join(dest,name)).mode&0o777,0o600);
    assert.equal(readFileSync(join(dest,readdirSync(dest).find(n=>n.startsWith('source-')&&n.endsWith('.txt'))!),'utf8'),f.sourceText);
    for(const name of files.filter(n=>n.endsWith('.md'))){const text=readFileSync(join(dest,name),'utf8');
      // Source/task literal evidence can itself contain wiki syntax; inspect only
      // rendered page navigation and batch index files.
      if(name.startsWith('task-')||name.startsWith('source-'))continue;
      for(const m of text.replace(/^```[\s\S]*?^```[ \t]*$/gm,'').matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g))assert.ok(existsSync(join(dest,m[1]+'.md')),`broken ${name}: ${m[0]}`);
    }
    const old=snapshot.navigation.views.find((v:any)=>v.page.id===f.delivery&&!v.retired&&v.page.requires.length);assert.ok(old);
    const required=snapshot.navigation.views.find((v:any)=>v.key===old.routes[f.connected.index]);assert.equal(required.page.id,f.connected.index);
    const currentIndex=snapshot.navigation.views.find((v:any)=>snapshot.navigation.current.includes(v.key)&&v.page.id===f.m.index);
    assert.notEqual(snapshot.navigation.views.find((v:any)=>v.key===currentIndex.routes[currentIndex.page.links[0].target]).page.id,f.delivery);
    assert.ok(snapshot.navigation.views.some((v:any)=>v.page.id===f.delivery&&v.retired));
    await assert.rejects(exportReadable(connection,dest));
    assert.ok(existsSync(join(dest,'Complete.json')));
    const cliDest=join(f.dir,'cli-export');
    const cli=spawn(process.execPath,[fileURLToPath(new URL('../src/readable-export.ts',import.meta.url)),connection,cliDest]);let stdout='',stderr='';cli.stdout.on('data',b=>stdout+=b);cli.stderr.on('data',b=>stderr+=b);const [status]=await once(cli,'exit');
    assert.equal(status,0,stderr);assert.equal(JSON.parse(stdout).memoir,f.m.memoir);assert.ok(existsSync(join(cliDest,'Complete.json')));
    if(process.env.MEMOIR_EXPORT_SAMPLE){const sample=reserveExport(process.env.MEMOIR_EXPORT_SAMPLE);writeReadableExport(sample,f.e.exportForAccount(f.a.token));}
  }finally{server.close();server.closeAllConnections();await once(server,'close');f.e.close();}
});
test('destination refusal and retained partial failure never overwrite or follow symlinks',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-export-path-')));
  mkdirSync(join(root,'real'));symlinkSync(join(root,'real'),join(root,'link'));
  assert.throws(()=>reserveExport(join(root,'link','new')),/export_destination/);
  const existing=join(root,'existing');writeFileSync(existing,'preserved');assert.throws(()=>reserveExport(existing));assert.equal(readFileSync(existing,'utf8'),'preserved');
  assert.throws(()=>reserveExport('relative'));assert.throws(()=>reserveExport(root+'/../escape'));
  const failed=join(root,'failed');await assert.rejects(exportReadable(join(root,'missing-connection'),failed));assert.ok(existsSync(join(failed,'Failed.txt')));assert.ok(!existsSync(join(failed,'Complete.json')));
});
test('authenticated remote export agrees with local snapshot, refuses private scopes and generic dispatch',async()=>{
  const f=exportFixture(),server=createMemoryService(f.e);server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
    const connection=join(f.dir,'remote.json');writeFileSync(connection,JSON.stringify({endpoint,credential:f.b.token}),{mode:0o600});
    const dest=join(f.dir,'remote-export');await exportReadable(connection,dest);
    assert.deepEqual(JSON.parse(readFileSync(join(dest,'Snapshot.json'),'utf8')),JSON.parse(JSON.stringify(f.e.exportForAccount(f.b.token))));
    const account=(credential:string,operation:string,args:Record<string,unknown>={})=>fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${credential}`},body:JSON.stringify({operation,...args})});
    assert.equal((await account(f.b.token,'readable_export',{memoir:f.m.editor})).status,403);
    assert.equal((await account(f.b.token,'backupInstance')).status,400);
    assert.equal((await account(f.b.token+'x','contract')).status,401);
  }finally{server.close();server.closeAllConnections();await once(server,'close');f.e.close();}
});

test('pending report text follows the submitting account while system navigation and published backtick-heavy sources remain whole',()=>{
  const f=exportFixture();try{
    const info='Unique supplied concern for a pending report scribe.';
    const request={request:sendReport(f.e,f.session.token,info).batch};
    const task=fixtureScribe(f.e,f.m.memoir,{assignment:'Investigate supplied originals.',batch:request.request},key());
    f.e.store.transaction(()=>{const p=f.e.store.get(f.m.index)!;p.data.requires=['sys_external'];f.e.store.put(p);f.e.store.put(row('revision',id('rev'),f.m.memoir,{page:p.data,reason:'fictional-system-requirement'},'',p.id));});
    const code='`x` '.repeat(80000),source={source:admit(f.e,f.session.token,'../../unsafe/name [title]',code)};
    const snapshot=f.e.exportForAccount(f.a.token);assert.equal(snapshot.requests.find(r=>r.id===request.request)!.data.items[0].text,info);
    const other=f.e.exportForAccount(f.b.token);
    assert.ok(!other.requests.some(r=>r.id===request.request));assert.ok(!other.tasks.some(r=>r.id===task.task));
    assert.ok(!JSON.stringify(other).includes(info));
    assert.ok(snapshot.tasks.some(t=>t.id===task.task));assert.ok(snapshot.navigation.views.some(v=>v.page.id==='sys_external'));
    const target=reserveExport(join(f.dir,'code-export'));writeReadableExport(target,snapshot);
    const sourceFile=readdirSync(target.root).find(n=>n.startsWith('source-unsafe-name-title-')&&n.endsWith('.txt'))!;
    assert.equal(readFileSync(join(target.root,sourceFile),'utf8'),code);
    for(const v of snapshot.navigation.views.filter(v=>v.page.memoir==='system')){
      const name=readdirSync(target.root).find(n=>n.startsWith('page-')&&n.endsWith(digest(v.key).slice(0,16)+'.md'))!;
      assert.doesNotMatch(readFileSync(join(target.root,name),'utf8'),/\[\[sys_/);
    }
    assert.ok(existsSync(join(target.root,'Complete.json')));assert.equal(snapshot.sources.find(s=>s.id===source.source)!.data.content,code);
  }finally{f.e.close();}
});
test('a credential from another native unit supplies no export or private-history authority',()=>{
 const f=exportFixture(),independent=setup();try{
  assert.throws(()=>f.e.exportForAccount(independent.a.token,f.m.memoir),/unavailable/);
  assert.throws(()=>f.e.exportForAccount(independent.a.token,f.m.editor),/unavailable/);
  assert.throws(()=>independent.e.exportForAccount(f.a.token,independent.m.memoir),/unavailable/);
 }finally{independent.e.close();f.e.close();}
});

test('nested managed vault export qualifies navigation without modifying exact source capture',()=>{
 const {e,m,a}=exportFixture();try{
  const snapshot=e.exportForAccount(a.token);
  const destination=join(realpathSync(mkdtempSync(join(tmpdir(),'memoir-nested-export-'))),'copy');
  const result=writeReadableExport(reserveExport(destination),snapshot,'snapshots/fictional/');
  assert.equal(result.memoir,m.memoir);
  assert.match(readFileSync(join(destination,'Start.md'),'utf8'),/\[\[snapshots\/fictional\/page-/);
  assert.match(readFileSync(join(destination,'History.md'),'utf8'),/\[\[snapshots\/fictional\/Start\|/);
  assert.deepEqual(JSON.parse(readFileSync(join(destination,'Snapshot.json'),'utf8')),JSON.parse(JSON.stringify(snapshot)));
 }finally{e.close();}
});

test('incremental local and remote packages reconstruct chain-backed inputs exactly and fail closed on broken evidence',async()=>{
  const f=exportFixture();const {ModelInputWriter}=await import('../src/model-input.ts');
  const task=f.e.store.get(f.task)!,session=f.e.store.list('session',{parent:f.task})[0],run='fictional-export-run';
  f.e.store.put(row('runner',run,f.m.memoir,{session:session.id},task.actor,f.task));
  const writer=new ModelInputWriter(f.e.store,{memoir:f.m.memoir,actor:task.actor,task:f.task,session:session.id,run});
  const messages=[{role:'user',content:'Café e\u0301 🧭\nWhole repeated source.'},{role:'user',content:'Café e\u0301 🧭\nWhole repeated source.'}];
  writer.event({call:run+':1',messages},'memoir','fictional');writer.event({call:run+':2',messages},'memoir','fictional');
  const expected=JSON.parse(JSON.stringify(f.e.exportForAccount(f.a.token))),server=createMemoryService(f.e);server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const connection=join(f.dir,'stream.json');writeFileSync(connection,JSON.stringify({endpoint:`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,credential:f.a.token}),{mode:0o600});
    const remote=join(f.dir,'chain-remote');await exportReadable(connection,remote);assert.deepEqual(JSON.parse(readFileSync(join(remote,'Snapshot.json'),'utf8')),expected);
    assert.doesNotMatch(readFileSync(join(remote,'Snapshot.json'),'utf8'),/messagesRef|model-input-chain/);
    const original=f.e.store.db.prepare("SELECT data FROM events WHERE type='model_request' AND subject=? ORDER BY seq DESC LIMIT 1").get(f.task)!;
    f.e.store.db.prepare('DELETE FROM records WHERE id=?').run(JSON.parse(String(original.data)).messagesRef.head);
    const failed=join(f.dir,'broken-evidence');await assert.rejects(exportReadable(connection,failed));assert.ok(!existsSync(join(failed,'Complete.json')));assert.ok(existsSync(join(failed,'Failed.txt')));
  }finally{server.close();server.closeAllConnections();await once(server,'close');f.e.close();}
});

test('stream rejects traversal, mismatched bytes/checksums, duplicate files and missing terminal receipt',async()=>{
  const {createServer}=await import('node:http'),{receiveReadablePackage}=await import('../src/readable-transfer.ts');
  for(const payload of [
    JSON.stringify({name:'../escaped',bytes:0,sha256:digest('')})+'\n',
    JSON.stringify({name:'Start.md',bytes:4,sha256:digest('abcd')})+'\nab',
    JSON.stringify({name:'Start.md',bytes:2,sha256:digest('wrong')})+'\nab',
    (JSON.stringify({name:'Start.md',bytes:0,sha256:digest('')})+'\n').repeat(2),
    JSON.stringify({name:'Start.md',bytes:0,sha256:digest('')})+'\n',
  ]){
    const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-bad-stream-'))),target=reserveExport(join(root,'copy'));
    const server=createServer((_req,res)=>{res.writeHead(200,{'content-type':'application/vnd.memoir-readable-export-1'});res.end(payload);});server.listen(0,'127.0.0.1');await once(server,'listening');
    try{await assert.rejects(receiveReadablePackage({endpoint:`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,credential:'fictional'},target));assert.ok(!existsSync(join(target.root,'Complete.json')));assert.ok(!existsSync(join(root,'escaped')));}
    finally{server.close();server.closeAllConnections();await once(server,'close');}
  }
});

test('read-only export constructor never migrates or writes main database or retained WAL',async()=>{
  const f=exportFixture();const {fileDigest}=await import('../src/readable-export.ts');
  try{
    const paths=[f.database,f.database+'-wal'].filter(existsSync),before=paths.map(fileDigest),events=f.e.store.db.prepare('SELECT count(*) AS n FROM events').get()!.n;
    const reader=new Engine(f.database,undefined,{readOnly:true,unit:f.unit});
    try{assert.equal(reader.exportForAccount(f.a.token).memoir.id,f.m.memoir);assert.equal(reader.store.writes,0);assert.throws(()=>reader.store.put(row('fictional','no-write',f.m.memoir,{})),/readonly|read.only/i);}
    finally{reader.close();}
    assert.deepEqual(paths.map(fileDigest),before);assert.equal(f.e.store.db.prepare('SELECT count(*) AS n FROM events').get()!.n,events);
    f.e.store.db.prepare("UPDATE config SET value='1' WHERE key='schema'").run();
    const unchanged=paths.map(fileDigest);assert.throws(()=>new Engine(f.database,undefined,{readOnly:true,unit:f.unit}),/schema_version/);assert.deepEqual(paths.map(fileDigest),unchanged);
  }finally{f.e.close();}
});

test('foreground capture keeps observations responsive, refuses a second capture and cancels on disconnect',async()=>{
  const f=exportFixture(),server=createMemoryService(f.e);server.listen(0,'127.0.0.1');await once(server,'listening');
  const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,headers={'content-type':'application/json',authorization:`Bearer ${f.a.token}`};
  const ui=commandsClient(endpoint,f.a.token);
  const post=(operation:string,args:any={},signal?:AbortSignal)=>fetch(endpoint,{method:'POST',headers,body:JSON.stringify({operation,...args}),signal});
  const NativeWorker=workerThreads.Worker,gate=new Int32Array(new SharedArrayBuffer(8));
  let captured:InstanceType<typeof NativeWorker>|undefined,completed=false;
  let reportExit!:(code:number)=>void;const exited=new Promise<number>(resolve=>{reportExit=resolve;});
  const preload='data:text/javascript,'+encodeURIComponent("import {workerData} from 'node:worker_threads';const gate=new Int32Array(workerData.cancelGate);Atomics.store(gate,0,1);Atomics.notify(gate,0);Atomics.wait(gate,1,0);");
  // Hold only the first real capture worker before its entry module executes.
  // Normal completion cannot masquerade as disconnect cancellation.
  workerThreads.Worker=class extends NativeWorker{
    constructor(filename:string|URL,options:WorkerOptions={}){
      const selected=!captured&&filename instanceof URL&&filename.pathname.endsWith('/readable-export-worker.ts');
      super(filename,selected?{...options,execArgv:[...(options.execArgv??process.execArgv),'--import',preload],workerData:{...options.workerData,cancelGate:gate.buffer}}:options);
      if(selected){captured=this;this.on('message',m=>{if(m?.ok)completed=true;});this.once('exit',code=>reportExit(code));}
    }
  };
  syncBuiltinESMExports();
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    await ui.contract();
    const controller=new AbortController(),first=post('readable_export',{},controller.signal).catch(()=>null);
    const readyBy=Date.now()+60_000;
    while(Atomics.load(gate,0)!==1){assert.ok(Date.now()<readyBy,'capture worker did not enter the gate');await new Promise(r=>setTimeout(r,5));}
    assert.equal(Atomics.load(gate,0),1,'the actual first worker reached the closed gate');assert.ok(captured);

    const started=performance.now();assert.equal((await ui.command('monitor',{view:'open'})).isError,false);assert.equal((await post('current_pages')).status,200);
    assert.ok(performance.now()-started<1000,'observation waited for export capture');
    assert.equal((await post('readable_export')).status,503);
    controller.abort();await first;
    const exit=await Promise.race([exited,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Disconnected capture did not terminate its gated worker')),60_000);})]);
    clearTimeout(timer);assert.equal(exit,1);assert.equal(completed,false);assert.equal(Atomics.load(gate,1),0,'the gate stayed closed until worker exit');
    workerThreads.Worker=NativeWorker;syncBuiltinESMExports();
    let resumed=false;const deadline=Date.now()+60_000;
    while(Date.now()<deadline){
      const response=await post('readable_export');
      if(response.status===200){await response.arrayBuffer();resumed=true;break;}
      assert.equal(response.status,503);
    }
    assert.ok(resumed,'cancelled capture did not release foreground admission');
  }finally{
    clearTimeout(timer);workerThreads.Worker=NativeWorker;syncBuiltinESMExports();
    Atomics.store(gate,1,1);Atomics.notify(gate,1);await captured?.terminate();
    server.close();server.closeAllConnections();await once(server,'close');f.e.close();
  }
});

test('HTTP gzip is negotiated while ordinary permissions and exact file framing remain intact',async()=>{
  const {request}=await import('node:http'),{gunzipSync}=await import('node:zlib');
  const f=exportFixture(),server=createMemoryService(f.e);server.listen(0,'127.0.0.1');await once(server,'listening');
  const url=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  const raw=(accept:string,memoir?:string)=>new Promise<{status:number;encoding:unknown;body:Buffer}>((resolve,reject)=>{
    const req=request(url,{method:'POST',headers:{'content-type':'application/json','accept-encoding':accept,authorization:`Bearer ${f.b.token}`}},res=>{
      const chunks:Buffer[]=[];res.on('data',b=>chunks.push(b));res.on('error',reject);
      res.on('end',()=>resolve({status:res.statusCode!,encoding:res.headers['content-encoding'],body:Buffer.concat(chunks)}));
    });req.on('error',reject);req.end(JSON.stringify({operation:'readable_export',...(memoir?{memoir}:{})}));
  });
  try{
    for(const [accept,compressed] of [['identity',false],['br',false],['gzip;q=0, br;q=1',false],['gzip;q=0.000, identity',false],['gzip;q=0.5',true],['GZIP; q=1.0',true]] as const){
      const response=await raw(accept);assert.equal(response.status,200);assert.equal(response.encoding,compressed?'gzip':undefined);
      const bytes=compressed?gunzipSync(response.body):response.body,text=bytes.toString('utf8');
      assert.ok(text.includes(f.sourceText));assert.doesNotMatch(text,/PRIVATE FOREIGN TITLE|PRIVATE EDITOR TEXT|PRIVATE BOB CORRESPONDENCE|PRIVATE HOST DIAGNOSTIC|PRIVATE EXTERNAL TASK/);
      if(compressed)assert.ok(response.body.length<bytes.length/4);
    }
    for(const denied of [f.foreign.memoir,f.m.editor,'unknown']){
      const response=await raw('gzip',denied);assert.equal(response.status,403);assert.equal(response.encoding,undefined);assert.equal(response.body.toString(),'{"error":"unavailable"}');
    }
  }finally{server.close();server.closeAllConnections();await once(server,'close');f.e.close();}
});

test('compressed transfer refuses malformed frames, corrupted gzip, missing trailer and a broken connection',async()=>{
  const {createServer}=await import('node:http'),{gzipSync}=await import('node:zlib');
  const frame=(name:string,text:string)=>JSON.stringify({name,bytes:Buffer.byteLength(text),sha256:digest(text)})+'\n'+text;
  const snapshot='{"exact":"Café 日本語 🧭"}\n',receipt={format:'memoir-readable-export-1',memoir:'fictional',snapshotSha256:digest(snapshot)};
  const whole=frame('Snapshot.json',snapshot)+frame('Start.md','Whole fictional batch\n')+JSON.stringify({complete:receipt})+'\n';
  const compressed=gzipSync(whole),corrupted=Buffer.from(compressed);corrupted[corrupted.length-5]^=255;
  const cases:[string,Buffer,boolean,string?][]=[
    ['complete',compressed,false],
    ['gzip-checksum',corrupted,false],
    ['gzip-trailer',compressed.subarray(0,compressed.length-8),false],
    ['interrupted',compressed.subarray(0,Math.floor(compressed.length/2)),true],
    ['file-checksum',gzipSync(whole.replace(digest(snapshot),'0'.repeat(64))),false],
    ['duplicate',gzipSync(frame('Start.md','')+whole),false],
    ['traversal',gzipSync(frame('../escape','')+whole),false],
    ['trailing-frame',gzipSync(whole+frame('Extra.md','late')),false],
    ['missing-receipt',gzipSync(frame('Snapshot.json',snapshot)+frame('Start.md','')),false],
    ['unsupported-encoding',compressed,false,'br'],
  ];
  for(const [name,body,interrupt,encoding='gzip'] of cases){
    const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-gzip-'))),dest=join(root,'copy');
    const server=createServer((_req,res)=>{
      res.writeHead(200,{'content-type':'application/vnd.memoir-readable-export-1','content-encoding':encoding});
      // Split compressed data across many reads, including inside Unicode and framing.
      let at=0;const send=()=>{if(res.destroyed)return;if(at<body.length){res.write(body.subarray(at,at+=7));setImmediate(send);}else if(interrupt)res.destroy();else res.end();};send();
    });server.listen(0,'127.0.0.1');await once(server,'listening');
    const connection=join(root,'Connection.json');writeFileSync(connection,JSON.stringify({endpoint:`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,credential:'fictional'}),{mode:0o600});
    try{
      if(name==='complete'){await exportReadable(connection,dest);assert.equal(readFileSync(join(dest,'Snapshot.json'),'utf8'),snapshot);assert.ok(existsSync(join(dest,'Complete.json')));}
      else{await assert.rejects(exportReadable(connection,dest),/Readable export failed/,name);assert.ok(existsSync(join(dest,'Started.json')));assert.ok(existsSync(join(dest,'Failed.txt')));assert.ok(!existsSync(join(dest,'Complete.json')));}
      assert.ok(!existsSync(join(root,'escape')));
    }finally{server.close();server.closeAllConnections();await once(server,'close');}
  }
});

test('earlier and current reports follow the submitting account through export and task inspection',()=>{
  const f=exportFixture();
  try{
    const member=f.e.contexts.open(f.b.token,key()),guest=f.e.createAccount(f.m.memoir,'Visitor');
    const visitor=f.e.contexts.open(guest.token,key());
    for(const s of [member,visitor]){prepare(f.e,s.token,s.entry);prepare(f.e,s.token,f.m.index);}
    const {batch}=sendReport(f.e,member.token,'Workshop submission.');
    const handling=f.e.tasks.launchBatch(batch,key());
    // Historical records predate the restricted intake flag. Removing that flag
    // changes the fixture's storage vintage, never the recorded submitter.
    for(const vintage of ['current','historical']){
      if(vintage==='historical')for(const id of [batch,handling.task]){
        const r=f.e.store.get(id)!;delete r.data.restrictedIntake;f.e.store.put(r);
      }
      for(const s of [member,f.session]){
        assert.equal(f.e.tasks.inspect(s.token,handling.task,false).view,'status');
        assert.equal(f.e.tasks.batchHandling(s.token,batch).task,handling.task);
        assert.throws(()=>f.e.tasks.history(s.token,handling.task),{code:'unavailable'});
        assert.equal(f.e.exportMemoir(s.token,f.m.memoir).requests.find(r=>r.id===batch)?.data.items[0].text,'Workshop submission.');
      }
      assert.throws(()=>f.e.tasks.inspect(visitor.token,handling.task,false),{code:'unavailable'});
      assert.throws(()=>f.e.tasks.batchHandling(visitor.token,batch),{code:'unavailable'});
      assert.ok(!f.e.exportForAccount(guest.token).requests.some(r=>r.id===batch));
    }
  }finally{f.e.close();}
});
