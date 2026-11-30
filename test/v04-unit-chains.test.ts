import {attachFixtureResources} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {once} from 'node:events';
import {createServer,type Server} from 'node:http';
import {generateKeyPair,exportJWK} from 'jose';
import {createAssistantMessageEventStream,type Model,type Api,type AssistantMessage} from '@earendil-works/pi-ai';
import type {StreamFn} from '@earendil-works/pi-agent-core';
import {createUnitEngine} from '../src/unit.ts';
import {createCommandEndpoint} from '../src/command-endpoint.ts';
import {grantDelegatedReading,revokeDelegatedReading,publicSigningKey,type DelegatedConfiguration} from '../src/delegated-read-auth.ts';
import {RemoteWorkerReads} from '../src/remote-worker-client.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {workerTools} from '../src/runner.ts';
import {contentRevision,type Page} from '../src/pages.ts';
import {id,row} from '../src/store.ts';
import {resolveHandle} from '../src/handles.ts';
import {retainForeignReference} from '../src/foreign-references.ts';
import {runWorker,worker,markdown} from './helpers.ts';
import {ConnectionEvidence,connectionTool} from './connection-evidence.ts';

const key=()=>crypto.randomUUID();
const workshopContext=(name:string)=>`The fictional ${name} workshop maintains its own calibration context for people deciding which local guidance applies to their work. Its notes describe this workshop’s conditions and keep them separate from the notes of the other workshops. Shared background can help a reader compare approaches, but a recommendation is a choice to investigate rather than a requirement to read everything connected to the workshop. A reader can use the local account on its own and follow the recommended background when that subject matters. This charter does not assert that another workshop has adopted the same process or that its later changes have already been checked here.`;
const text=(r:any)=>r.content.map((c:any)=>c.text??'').join('\n');
const context=(r:any)=>{assert.equal(r.isError,undefined,text(r));const match=/Context ID: (c-[a-z0-9]+)/.exec(text(r));assert.ok(match,text(r));return match[1];};
const close=(server:Server)=>new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
const simulation:Model<Api>={id:'unit-chain-script',name:'Fictional unit chain writer',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',
  input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
type Action={name:string;arguments:any};
type Step=(previous:any)=>Action;
const action=(name:string,args:any):Step=>()=>({name,arguments:args});
function scripted(steps:Step[],evidence:ConnectionEvidence,actor:{unit:string;task:string}):StreamFn {
  let index=0;
  return (_model,c)=>{
    const last=c.messages.findLast((m:any)=>m.role==='toolResult') as any;
    const previous=last?JSON.parse(last.content[0].text):undefined;
    evidence.record('actor.previous',{...actor,step:index,previous});
    assert.ok(!previous?.error,JSON.stringify(previous));
    const next=steps[index++]?.(previous);assert.ok(next,'Script must finish its task');
    const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:`chain-${index}`,name:next.name,arguments:next.arguments}],
      api:'openai-responses',provider:'simulation',model:simulation.id,usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
    const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'toolUse',message});return stream;
  };
}

/** Every scope is a real v0.4 unit. Cohosting shares only one HTTP listener,
 * routing by configured path before authentication; it never shares a Store.
 * Separate-host mode uses distinct listeners and unit-private state roots. */
async function fixture(cohost:boolean){
  const evidence=new ConnectionEvidence('memoir-v04-unit-chains-'),root=evidence.root;
  const make=async(name:string)=>{
    const directory=join(root,name),{engine:e,unit}=createUnitEngine(directory,name,key());
    attachFixtureResources(e,join(root,name+'-resources.sqlite'));e.setResource('simulation',true);e.configureInternalExecution(unit.memoir,'simulation');
    const owner=e.createCredential(unit.memoir,'Fictional owner','owner'),member=e.createCredential(unit.memoir,'Fictional participant');
    e.fund(unit.memoir,100000,key());
    const signingKey=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
    const config:DelegatedConfiguration={endpoint:'',issuers:[]};
    return {name,directory,e,unit,owner,member,signingKey,config,handler:createCommandEndpoint(e,{delegated:config})};
  };
  const a=await make('alpha'),b=await make('beta'),c=await make('gamma'),units=[a,b,c],servers:Server[]=[];
  const traffic:{unit:string;operation:string}[]=[],offline=new Set<string>(),originalFetch=globalThis.fetch;
  const listen=async(server:Server)=>{servers.push(server);server.listen(0,'127.0.0.1');await once(server,'listening');return `http://127.0.0.1:${(server.address() as any).port}`;};
  if(cohost){
    const host=await listen(createServer((req,res)=>{const selected=units.find(u=>req.url===`/${u.name}/v1/commands`);if(!selected){res.writeHead(404);res.end();return;}void selected.handler(req,res);}));
    for(const u of units)u.config.endpoint=`${host}/${u.name}/v1/commands`;
  }else for(const u of units)u.config.endpoint=await listen(createServer(u.handler))+'/v1/commands';
  const grants:string[]=[];
  for(let i=0;i<units.length;i++){
    const from=units[i],to=units[(i+1)%units.length],kid=from.name+'-key';
    const grant=grantDelegatedReading(to.e,to.unit.memoir,from.unit.memoir,kid,publicSigningKey(from.signingKey));grants.push(grant);
    from.config.issuers.push({memoir:from.unit.memoir,kid,privateJwk:from.signingKey,routes:[{name:to.name,target:to.unit.memoir,grant,endpoint:to.config.endpoint}]});
    from.e.remoteReads=new RemoteWorkerReads(from.e,()=>from.config.issuers[0].routes.map(route=>({from:from.unit.memoir,name:route.name!,target:route.target,grant:route.grant,endpoint:route.endpoint})),{privateStateRoot:from.directory,configuration:()=>from.config});
  }
  globalThis.fetch=async(input,init)=>{
    const selected=units.find(u=>String(input)===u.config.endpoint);
    if(selected){traffic.push({unit:selected.name,operation:JSON.parse(String(init?.body)).operation});if(offline.has(selected.name))throw Error('Fictional peer offline');}
    return originalFetch(input,init);
  };
  const clients:MemoirClient[]=[];
  const client=(u=a,token=u.member.token)=>{const client=new MemoirClient([{name:u.name,backend:new HttpCommandBackend(u.config.endpoint,token)}]);clients.push(client);return client;};
  evidence.observe(units.map(u=>u.e),{terminalDurable:true});
  return {a,b,c,units,grants,traffic,offline,client,evidence,close:async()=>{evidence.beforeClose();globalThis.fetch=originalFetch;for(const client of clients)client.close();for(const server of servers)await close(server);for(const u of units)u.e.close();evidence.cleanup();}};
}
type Fixture=Awaited<ReturnType<typeof fixture>>;
type Unit=Fixture['a'];

/** HTTP contribution -> batch -> real durable worker -> exact review/commit.
 * The scripted model chooses tools but never writes the published graph. */
async function publish(f:Fixture,u:Unit,recommend:string,follow=true,update?:string){
  const client=f.client(u),ctx=context(await client.call({command:'startup'})),excerpt=update??workshopContext(u.name),title=update?'Fictional local calibration update':'Fictional workshop charter';
  for(const [command,args] of [
    ['source',{title,excerpt}],
    ['contribute',{text:update?'Keep the supplied update alongside the existing calibration context and retain its optional background.':`Keep the supplied local calibration context and recommend ${recommend} as optional background.`,pages:['index'],sources:[1]}],
    ['send',{}]
  ] as const){
    const result=await client.call({command,context:ctx,arguments:{memoir:u.name,...args}});assert.equal(result.isError,undefined,text(result));
  }
  const batch=u.e.store.list('batch',{memoir:u.unit.memoir,state:'pending'}).at(-1)!;assert.ok(batch);assert.equal(batch.data.kind,'report');assert.equal(batch.data.items.length,1);
  const supplied=batch.data.sources.filter((source:string)=>u.e.store.get(source)!.data.description===title);assert.equal(supplied.length,1);assert.equal(u.e.store.get(supplied[0])!.data.content,excerpt);
  const task=u.e.tasks.launchBatch(batch.id,key());let source='',oldSource='',priorMarkdown='';
  const [memoir,page]=recommend.split(':');
  const steps:Step[]=[action('read',{page:'index'}),previous=>{
    assert.equal(previous.status,'delivered');priorMarkdown=previous.markdown;return {name:'batch_read',arguments:{}};
  },previous=>{
    assert.equal(previous.nextOffset,null);const report=JSON.parse(previous.text);assert.equal(report.kind,'report');assert.equal(report.items.length,1);
    source=report.sources.find((entry:any)=>entry.title===title).source;return {name:'source_read',arguments:{source}};
  }];
  const next=()=>follow?{name:'read',arguments:{memoir,page}}:{name:'edit_prepare',arguments:{page:'index'}};
  if(update){
    steps.push(previous=>{assert.equal(previous.content,excerpt);oldSource=/^\[\^calibration\]: (\S+)/m.exec(priorMarkdown)![1];return {name:'source_read',arguments:{source:oldSource}};});
    steps.push(previous=>{assert.equal(previous.content,workshopContext(u.name));return next();});
  }else steps.push(previous=>{assert.equal(previous.content,excerpt);return next();});
  if(follow)steps.push(previous=>{assert.equal(previous.result.status,'delivered');return {name:'edit_prepare',arguments:{page:'index'}};});
  steps.push(()=>({name:'draft_write',arguments:{page:'index',markdown:update?priorMarkdown+`

${update}[^update]

[^update]: ${source} ${title}.`:markdown('Index',`${excerpt}[^calibration]

[^calibration]: ${source} ${title}.`,[recommend])}}),action('read',{page:'system:publish'}),
    ()=>({name:'publication_review',arguments:{summary:'Keep useful optional background',explanation:'The recommendation is navigation; local knowledge remains independently readable.',sources:[...(oldSource?[oldSource]:[]),source]}}),
    result=>{assert.ok(result.token,JSON.stringify(result));return {name:'publication_commit',arguments:{token:result.token}};},
    action('item_confirm',{item:1,result:'saved',pages:['index']}),
    action('task_finish',{outcome:'success',completion:'Published fictional optional context; this scripted check does not evaluate model judgment.'}));
  const result=await runWorker(u.e,task.task,{model:simulation,thinkingLevel:'medium',stream:scripted(steps,f.evidence,{unit:u.name,task:task.task}),maxCalls:30,contextCeiling:100000,charge:()=>1});
  assert.equal(result.state,'finished',JSON.stringify(u.e.store.list('incident')));
  const replied=u.e.store.get(batch.id)!;assert.equal(replied.state,'replied');assert.equal(replied.data.reply.task,task.task);assert.equal(replied.data.reply.outcome,'success');
  assert.equal(u.e.store.db.prepare("SELECT count(*) n FROM events WHERE subject=? AND type='reply'").get(task.task)!.n,1);
  const publications=u.e.store.list('publication',{parent:task.task});assert.equal(publications.length,1);
  assert.deepEqual(publications[0].data.sources,[...(oldSource?[resolveHandle(u.e.store,oldSource)]:[]),supplied[0]]);
  assert.ok(u.e.page(u.unit.ordinary.root).body.includes(workshopContext(u.name)));if(update)assert.ok(u.e.page(u.unit.ordinary.root).body.includes(update));
  const received=await client.call({command:'wait',context:ctx,arguments:{memoir:u.name,batch:batch.id}});assert.equal(received.isError,undefined,text(received));assert.equal(JSON.parse(text(received)).reply,replied.data.reply.text,JSON.stringify(received));
}

async function story(f:Fixture){
  await publish(f,f.b,'gamma:index');await publish(f,f.a,'beta:index');await publish(f,f.c,'alpha:index');
  for(const u of f.units){const page=u.e.page(u.unit.ordinary.root);assert.equal(page.requires.length,1);assert.deepEqual(page.links,[]);}
}
const read=(client:MemoirClient,ctx:string,memoir:string,page='index')=>client.call({command:'read',context:ctx,arguments:{memoir,page}});
function workerCall(u:Unit){
  const w=worker(u.e,u.unit.memoir),tools=workerTools(u.e,w.token,'report');
  return {w,call:async(name:string,args:any)=>{const tool=tools.find(t=>t.name===name)!;assert.ok(tool);return connectionTool(u.e,name,args,async()=>{const input=tool.prepareArguments?await tool.prepareArguments(args):args;return JSON.parse((await tool.execute(key(),input as any) as any).content[0].text);});}};
}

for(const cohost of [true,false]){
  const topology=cohost?'cohosted units':'separate unit hosts';
  test(`${topology}: authored A→B→C→A recommendations require deliberate HTTP and worker follows`,async()=>{
    const f=await fixture(cohost);try{
      await story(f);const before=f.traffic.length,client=f.client(),ctx=context(await client.call({command:'startup'}));
      assert.ok(f.traffic.slice(before).every(t=>t.unit==='alpha'),'startup never preloads B or C');
      let mark=f.traffic.length;const beta=await read(client,ctx,'beta');assert.equal(beta.isError,undefined,text(beta));assert.match(text(beta),/Recommended context \(optional\).*gamma:index/);
      assert.ok(f.traffic.slice(mark).every(t=>t.unit!=='gamma'),'B recommendation never reads C');
      mark=f.traffic.length;const gamma=await read(client,ctx,'gamma');assert.equal(gamma.isError,undefined,text(gamma));assert.match(text(gamma),/fictional gamma workshop/);
      assert.ok(f.traffic.slice(mark).some(t=>t.unit==='gamma'));assert.ok(!f.traffic.slice(mark).some(t=>t.unit==='alpha'),'C cycle never reopens A');
      const actor=workerCall(f.a);mark=f.traffic.length;await actor.call('read',{page:'index'});assert.equal(f.traffic.length,mark);
      await actor.call('read',{memoir:'beta',page:'index'});mark=f.traffic.length;
      const terminal=await actor.call('read',{memoir:'gamma',page:'index'});assert.match(terminal.result.markdown,/fictional gamma workshop/);
      assert.ok(f.traffic.slice(mark).some(t=>t.unit==='gamma'));
      assert.equal(f.a.e.store.get(f.c.unit.ordinary.root),undefined,'foreign observations are not live foreign pages');
      assert.equal(f.a.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(f.c.unit.ordinary.root)!.n,0);
      assert.equal(f.a.e.session(actor.w.token).memoir,f.a.unit.memoir);
    }finally{await f.close();}
  });

  test(`${topology}: transitive reads give no participation or editor access; scope retains local labels but denies sources`,async()=>{
    const f=await fixture(cohost);try{
      await story(f);const client=f.client(),ctx=context(await client.call({command:'startup'}));await read(client,ctx,'beta');await read(client,ctx,'gamma');
      const sourceState=()=>[f.b,f.c].map(u=>({
        records:['account','task','unsent_items','batch','source','message','publication'].map(kind=>u.e.store.list(kind)),
        events:u.e.store.db.prepare('SELECT * FROM events ORDER BY seq').all(),
        receipts:u.e.store.db.prepare('SELECT * FROM receipts ORDER BY actor,key').all()
      }));
      const counts=sourceState();
      for(const [command,args] of [['contribute',{text:'Forbidden contribution',pages:['index'],sources:'own account'}],['source',{title:'Forbidden source',excerpt:'A fictional contribution must stay out of Gamma.'}],['send',{}]] as const){
        const refused=await client.call({command,context:ctx,arguments:{memoir:'gamma',...args}});assert.equal(refused.isError,true,command);assert.equal(JSON.parse(text(refused)).error,'remote_read_only',text(refused));
      }
      const privatePage=f.c.e.store.get<Page>(f.c.unit.editor.root)!;
      privatePage.data.body='PRIVATE-EDITOR-CALIBRATION-SENTINEL';privatePage.data.revision=contentRevision(privatePage.data);f.c.e.store.put(privatePage);
      const privateRead=await read(client,ctx,'gamma-editor-memory');assert.equal(privateRead.isError,true);assert.doesNotMatch(text(privateRead),/PRIVATE-EDITOR-CALIBRATION-SENTINEL/);
      assert.deepEqual(sourceState(),counts,'rejected client contributions leave source records, events and receipts unchanged');
      const actor=workerCall(f.a);await actor.call('read',{memoir:'beta',page:'index'});await actor.call('read',{memoir:'gamma',page:'index'});
      const beforeWorker=sourceState();
      await assert.rejects(()=>actor.call('draft_write',{page:'gamma:index',markdown:markdown('Index',workshopContext('unauthorized'))}),{code:'unavailable'});
      await assert.rejects(()=>actor.call('read',{memoir:'gamma-editor-memory',page:'index'}),(error:any)=>{assert.doesNotMatch(error.message,/PRIVATE-EDITOR-CALIBRATION-SENTINEL/);return true;});
      assert.deepEqual(sourceState(),beforeWorker,'valid worker write/private-read attempts preserve source records, events and receipts');
      // Change only the source after publication. A legitimately owns the old
      // inert beta:index label, but has never incorporated these fresh names.
      for(const source of [f.b,f.c]){
        const page=source.e.store.get<Page>(source.unit.ordinary.root)!;
        page.data.title='Fresh private source label';page.data.name='fresh-private-source-label';page.data.body+=' FRESH-SOURCE-CONTENT-SENTINEL';
        page.data.revision=contentRevision(page.data);source.e.store.put(page);
      }
      const restricted=f.a.e.createCredential(f.a.unit.memoir,'Fictional restricted reader','ordinary',[f.a.unit.memoir]);
      const limited=f.client(f.a,restricted.token),before=f.traffic.length,start=await limited.call({command:'startup'}),limitedCtx=context(start);
      assert.equal((await read(limited,limitedCtx,'beta')).isError,true);assert.equal((await read(limited,limitedCtx,'gamma')).isError,true);
      assert.ok(f.traffic.slice(before).every(t=>t.unit==='alpha'),'restricted connection never contacts a source');
      assert.match(text(start),/beta:index/,'restriction does not erase A-owned retained navigation');
      assert.doesNotMatch(text(start),/fresh-private-source-label|FRESH-SOURCE-CONTENT-SENTINEL|PRIVATE-EDITOR-CALIBRATION-SENTINEL|fictional beta workshop|fictional gamma workshop/);
    }finally{await f.close();}
  });

  test(`${topology}: revocation and offline peers leave local advice readable and independently writable`,async()=>{
    const f=await fixture(cohost);try{
      await story(f);const client=f.client(),ctx=context(await client.call({command:'startup'}));await read(client,ctx,'beta');await read(client,ctx,'gamma');
      revokeDelegatedReading(f.c.e,f.grants[1]);
      const denied=await read(client,ctx,'gamma');assert.equal(denied.isError,true);assert.doesNotMatch(text(denied),/fictional gamma workshop/);
      const fresh=f.client(),freshCtx=context(await fresh.call({command:'startup'}));await read(fresh,freshCtx,'beta');
      const freshDenied=await read(fresh,freshCtx,'gamma');assert.equal(freshDenied.isError,true);assert.doesNotMatch(text(freshDenied),/fictional gamma workshop/);
      const actor=workerCall(f.a);await actor.call('read',{memoir:'beta',page:'index'});
      await assert.rejects(()=>actor.call('read',{memoir:'gamma',page:'index'}),/connection unavailable/);
      f.offline.add('beta');f.offline.add('gamma');const before=f.traffic.length;
      assert.match(text(await read(client,ctx,'alpha')),/fictional alpha workshop/);
      await publish(f,f.a,'beta:index',false,'The fictional alpha workshop keeps an independent local calibration update.');
      assert.ok(f.traffic.slice(before).every(t=>t.unit==='alpha'),'retained unopened advice does no remote work');
      const failed=await read(client,ctx,'beta');assert.equal(failed.isError,true);
      assert.equal(f.a.e.store.list('publication').length,2);
    }finally{await f.close();}
  });

  test(`${topology}: reused source names keep stored identity and a forged onward route cannot substitute another unit`,async()=>{
    const f=await fixture(cohost);try{
      await story(f);const reference=f.b.e.store.list('foreign-reference').find(r=>r.data.memoir===f.c.unit.memoir)!;assert.ok(reference);
      const client=f.client(),ctx=context(await client.call({command:'startup'}));await read(client,ctx,'beta');await read(client,ctx,'gamma');
      // Adversarial source mutation only: the advisory references were published
      // above by durable workers. Name lookup and retained identity are distinct.
      const original=f.c.e.store.get<Page>(f.c.unit.ordinary.root)!;
      original.data.title='Renamed';original.data.name='renamed';
      const replacement:Page={id:id('p'),memoir:f.c.unit.memoir,title:'Index',name:'index',body:'Fictional replacement calibration topic.',parent:original.id,requires:[],links:[],revision:'',updated:f.c.e.now()};
      replacement.revision=contentRevision(replacement);f.c.e.store.put(row('page',replacement.id,f.c.unit.memoir,replacement));
      original.data.body+='\n\n[[index]] describes a different calibration topic.';original.data.links.push({target:replacement.id,door:false});original.data.revision=contentRevision(original.data);f.c.e.store.put(original);
      const withheld=await read(client,ctx,'gamma');assert.doesNotMatch(text(withheld),/Fictional replacement calibration topic/,'changed canonical ancestor still withholds the replacement');
      const renamed=await read(client,ctx,'gamma','renamed');assert.match(text(renamed),/fictional gamma workshop/);
      const selected=await read(client,ctx,'gamma');assert.match(text(selected),/Fictional replacement calibration topic/);
      assert.equal(f.b.e.store.get(reference.id)!.data.page,original.id,'stored advice never rebinds to the replacement');
      assert.deepEqual(f.b.e.page(f.b.unit.ordinary.root).requires,[reference.id]);
      const fresh=f.client(),freshCtx=context(await fresh.call({command:'startup'}));await read(fresh,freshCtx,'beta');
      // The advertised target identity remains Gamma, but its endpoint is Alpha.
      f.b.config.issuers[0].routes[0].endpoint=f.a.config.endpoint;
      const refused=await read(fresh,freshCtx,'gamma');assert.equal(refused.isError,true);
      assert.doesNotMatch(text(refused),/fictional alpha workshop|fictional gamma workshop|Fictional replacement calibration topic/);
    }finally{await f.close();}
  });

  test(`${topology}: a cyclic permission graph terminates discovery for an unreachable retained identity`,async()=>{
    const f=await fixture(cohost);try{
      await story(f);
      // Negative fixture: a navigation remnant has no current grant. An inert
      // retained reference cannot mint authority even when discovery cycles.
      const missing=retainForeignReference(f.a.e.store,f.a.unit.memoir,{memoir:id('m'),page:id('p'),route:'lost',name:'index'});
      const page=f.a.e.store.get<Page>(f.a.unit.ordinary.root)!;page.data.requires.push(missing.id);page.data.revision=contentRevision(page.data);f.a.e.store.put(page);
      const client=f.client(),ctx=context(await client.call({command:'startup'}));let before=f.traffic.length;
      const denied=await read(client,ctx,'lost');assert.equal(denied.isError,true);
      // Discovery deduplicates authority paths, not endpoints. Closing this
      // cycle revisits the loaded Alpha account once, then stops at its already
      // visited Beta authority. This asserts the bounded observed protocol.
      assert.deepEqual(f.traffic.slice(before).filter(t=>t.operation==='delegated_discover').map(t=>t.unit),['alpha','beta','gamma','alpha']);
      assert.ok(!f.traffic.slice(before).some(t=>t.operation==='delegated_read'),'discovery cannot preload pages');
      const actor=workerCall(f.a);await actor.call('read',{page:'index'});before=f.traffic.length;
      await assert.rejects(()=>actor.call('read',{memoir:'lost',page:'index'}));
      assert.ok(f.traffic.slice(before).filter(t=>t.operation==='delegated_discover').length<=3,JSON.stringify(f.traffic.slice(before)));
      assert.ok(!f.traffic.slice(before).some(t=>t.operation==='delegated_read'),'worker discovery cannot preload pages');
      assert.equal(f.a.e.store.get(missing.data.page),undefined);
    }finally{await f.close();}
  });
}
