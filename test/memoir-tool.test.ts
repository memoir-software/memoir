import {attachFixtureResources} from './helpers.ts';
import {releasedStorage} from './released-storage.ts';
import {row} from '../src/store.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdtempSync,writeFileSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Engine} from '../src/engine/core.ts';
import {createUnitEngine} from '../src/unit.ts';
import {storedRow} from '../src/content.ts';
import {workerTools} from '../src/runner.ts';
import {handleFor} from '../src/handles.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {MemoirTool,commandTeaching} from '../src/memoir-tool.ts';
import {accountCommandNames} from '../src/account-commands.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {worker,prepare,markdown,fixtureScribe} from './helpers.ts';
import {waitLimits} from '../src/batch-wait.ts';
import {supportRule} from '../src/refusals.ts';

const key=()=>crypto.randomUUID();
const text=(r:any)=>r.content[0].text as string;
const decode=(r:any)=>JSON.parse(text(r).split('\n')[0]);
// Refusals produced by the wrapper itself, before any bridge operation runs.
const wrapperRefusals=['unknown_command','invalid_arguments'];

function instance(){
  const dir=mkdtempSync(join(tmpdir(),'memoir-one-tool-')),{engine:e,unit}=createUnitEngine(join(dir,'unit'),'Fictional workshop','found'),database=e.databasePath;
  const host=attachFixtureResources(e,join(dir,'host.sqlite'));e.attachFeedbackState(host);e.setResource('simulation',true);
  const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(m.memoir,'Fictional owner',true);e.fund(m.memoir,100000,'fund');
  return {dir,database,e,m,a};
}

test('every former operation is reachable through the one memoir tool',async()=>{
  const f=instance(),bridge=new MemoryBridge(f.e,f.a.token,true);
  const tool=new MemoirTool({list:async()=>({tools:bridge.list()}),call:(name,args,context,id)=>bridge.callAsync(name,args,context,id)});
  const main=key(),exercised=new Set<string>();
  const call=async(command:string,args:any={})=>{exercised.add(command);return tool.call(command,args,main,key());};
  const ok=async(command:string,args:any={})=>{const result=await call(command,args);assert.equal(result.isError,undefined,`${command}: ${text(result)}`);return result;};
  const reached=async(command:string,args:any={})=>{const result=await call(command,args);if(result.isError)assert.ok(!wrapperRefusals.includes(decode(result).error),`${command}: ${text(result)}`);return result;};
  try{
    const available=decode(await ok('help')).commands as string[];
    assert.deepEqual(decode(await ok('help',{command:'read'})),{command:'read',arguments:{page:{type:'string',minLength:1},document:{anyOf:[{type:'string',const:'page'},{type:'string',const:'editorial-rules'}]},revision:{type:'string',minLength:1},memoir:{type:'string',minLength:1}},required:['page','memoir'],teaching:{memoir:'system',page:'external'}});
    const startup=text(await ok('startup'));
    assert.match(startup,/^Startup complete\. Memoir: memoir\./);
    for(const heading of ['# system / purpose','# system / external','# memoir / index'])assert.ok(startup.includes(heading),heading);
    assert.match(text(await ok('startup')),/Preparation is current/);
    await ok('status',{memoir:'memoir'});
    assert.match(text(await ok('read',{memoir:'system',page:'commands'})),/# system \/ commands/);
    await reached('read',{memoir:'memoir',page:'index',document:'editorial-rules'});
    // A plain native unit exposes an empty historical archive directory.
    assert.deepEqual(decode(await reached('archives',{memoir:'memoir'})).archives,[]);
    await ok('preparation',{memoir:'memoir',page:'index'});
    assert.match(text(await ok('read_with_preparation',{memoir:'memoir',page:'index'})),/^Requested read: read\(\{"memoir":"memoir","page":"index"\}\)\n\n# memoir \/ index/);
    await ok('find',{memoir:'memoir',query:'workshop'});
    await ok('source',{memoir:'memoir',title:'Fictional delivery note',excerpt:'Deliveries arrive before nine.'});
    await ok('source',{memoir:'memoir',excerpt:'Fictional notes',title:'Fictional captured notes, today'});
    assert.deepEqual(decode(await ok('contribute',{memoir:'memoir',text:'Deliveries arrive before nine.',pages:['index'],sources:[1]})),{item:1,sources:[1]});
    assert.deepEqual(decode(await ok('contribute',{memoir:'memoir',text:'Mistaken item.',sources:[2]})),{item:2,sources:[2]});
    await ok('unsent',{memoir:'memoir',remove:{item:2}});
    assert.deepEqual(decode(await ok('unsent',{memoir:'memoir'})).items.map((i:any)=>i.item),[1]);
    const sent=decode(await ok('send',{memoir:'memoir'})),batch=sent.batches[0].batch,sentBatch=f.e.store.get(batch)!;
    const [source,captured]=sentBatch.data.sources as string[],request=batch;
    assert.equal(decode(await reached('source_read',{memoir:'memoir',source:captured})).error,'unavailable');
    waitLimits.boundMs=200;
    assert.match(decode(await ok('wait',{batch:batch})).next,/Call wait again/);
    assert.deepEqual(decode(await ok('sent',{memoir:'memoir'})).batches.map((p:any)=>p.batch),[batch]);
    await ok('failure_notices',{memoir:'memoir'});
    // A scripted scribe publishes the request so history, publication and task commands have records.
    const w=worker(f.e,f.m.memoir,request);prepare(f.e,w.token,f.m.index);
    f.e.prepareEdit(w.token,f.m.index);f.e.draft(w.token,f.m.index,markdown('Index','The workshop keeps practical guidance together so readers can prepare a delivery from a shared account of the arrangements. This overview introduces the information supplied by its participants and the evidence they retained, while the sections below keep concrete details available for later checking. A reader can follow the cited note to distinguish what was actually reported from an assumption about a later delivery. Updating the guidance should preserve that distinction and its earlier evidence, so future sessions can use the record without reconstructing the conversation that supplied it.\n\nDeliveries arrive before nine.[^1]\n\n[^1]: '+source),key());
    f.e.publish(w.token,f.e.review(w.token,'Save delivery time','Retain the supplied time.',[source],key()).token,key());
    f.e.batches.confirm(w.token,{item:1,result:'saved',pages:[f.m.index]},key());f.e.tasks.finish(w.token,'success','Saved the delivery time.',key());
    await ok('read',{memoir:'memoir',page:'index'});
    assert.equal(decode(await ok('source_read',{memoir:'memoir',source})).content,'Deliveries arrive before nine.');
    await ok('source_read_part',{memoir:'memoir',source});
    const located=decode(await ok('source_locate',{memoir:'memoir',source,quote:'Deliveries'}));
    await ok('source_passage',{memoir:'memoir',source,version:located.version,offset:located.matches[0].offset,limit:30});
    await ok('source_reference',{memoir:'memoir',page:'index',reference:'1'});
    const history=decode(await ok('page_history',{memoir:'memoir',page:'index'}));
    const snapshot=JSON.stringify(history).match(/"revision":"(r-[^"]+)"/)![1];
    await ok('history_read',{memoir:'memoir',page:'index',snapshot});
    const passage=decode(await ok('passage_history',{memoir:'memoir',page:'index',quote:'Deliveries arrive before nine.'}));
    await ok('publication_read',{memoir:'memoir',publication:JSON.stringify(passage).match(/"publication":"(e-[^"]+)"/)![1]});
    await ok('task_inspect',{memoir:'memoir',task:w.task});
    assert.equal(decode(await reached('task_history',{memoir:'memoir',task:w.task})).error,'unavailable');
    const visible=fixtureScribe(f.e,f.m.memoir,{assignment:'Fictional public history.'}).task;
    const events=decode(await ok('task_history',{memoir:'memoir',task:visible}));
    await ok('task_history_event',{memoir:'memoir',task:visible,event:events.events[0].seq});
    // The owner acts as editor with the editor's own tools.
    assert.equal(decode(await ok('editor_status',{memoir:'memoir'})).backgroundEditor,null);
    await ok('editor_inbox',{memoir:'memoir'});
    await ok('editor_activity',{memoir:'memoir',days:7});
    assert.equal(decode(await ok('editor_explore',{memoir:'memoir'})).target.page,'index');
    await ok('editor_page_usage',{memoir:'memoir',page:'index'});
    assert.equal(decode(await ok('onboarding',{memoir:'memoir',offers:'off'})).offers,'off');
    await ok('message',{memoir:'memoir',text:'Fictional note for the editor.'});
    await ok('feedback',{memoir:'memoir',text:'Fictional run: the one tool was clear.'});
    assert.deepEqual(decode(await ok('send',{memoir:'memoir'})).delivered,[3,4]);
    assert.deepEqual(available.filter(command=>!exercised.has(command)),[]);
    assert.deepEqual([...exercised].filter(command=>!available.includes(command)),[]);
  }finally{f.e.close();}
});

test('the wrapper refuses unknown commands and teaches the arguments of a refused command',async()=>{
  const f=instance();try{
    let dispatched=0;const bridge=new MemoryBridge(f.e,f.a.token);
    const tool=new MemoirTool({list:async()=>({tools:bridge.list()}),call:async(name,args,context,id)=>{dispatched++;return bridge.call(name,args,context,id);}});
    const refusal=async(command:string,args:any)=>{const result=await tool.call(command,args,'main',key());assert.equal(result.isError,true);return decode(result);};
    const unknown=await refusal('fund',{amount:1});
    assert.equal(unknown.error,'unknown_command');assert.ok(unknown.commands.includes('contribute'));
    assert.equal(dispatched,0);
    const wrong=await refusal('contribute',{memoir:'memoir',sources:'own account'});
    assert.equal(wrong.error,'invalid_arguments');assert.equal(wrong.command,'contribute');
    assert.deepEqual(wrong.required,['text','sources','memoir']);assert.deepEqual(wrong.teaching,{memoir:'system',page:'report-help'});
    assert.equal(JSON.stringify(wrong).includes('_memoir'),false);
    assert.match(wrong.message,/below\. Missing argument: text\.$/);
    // A contribution that does not say what it rests on gets the rule itself.
    const unstated=await refusal('contribute',{memoir:'memoir',text:'A fact.'});
    assert.equal(unstated.error,'invalid_arguments');assert.equal(unstated.message,supportRule+' Missing argument: sources.');
    assert.ok((await refusal('contribute',{memoir:'memoir'})).message.startsWith(supportRule));
    // Missing arguments and wrong types are named, never their values.
    assert.match((await refusal('read',{memoir:'memoir'})).message,/below\. Missing argument: page\.$/);
    assert.match((await refusal('read',{})).message,/below\. Missing arguments: page, memoir\.$/);
    const typed=await refusal('read',{memoir:'memoir',page:5});
    assert.match(typed.message,/below\. Invalid value for page\.$/);assert.deepEqual(typed.required,['page','memoir']);
    assert.match((await refusal('contribute',{memoir:'memoir',text:['A secret fact.'],sources:'own account'})).message,/below\. Invalid value for text\.$/);
    assert.doesNotMatch(JSON.stringify(await refusal('contribute',{memoir:'memoir',text:['A secret fact.'],sources:'own account'})),/secret/);
    assert.match((await refusal('contribute',{memoir:'memoir',text:'A fact.',page:'index',sources:'own account'})).message,/below\. Unexpected argument: page\.$/);
    // A source's text is its excerpt; the earlier name is refused, not aliased (#501).
    const renamed=await refusal('source',{memoir:'memoir',title:'Fictional note',content:'Deliveries arrive before nine.'});
    assert.deepEqual(renamed.required,['title','excerpt','memoir']);assert.match(renamed.message,/Unexpected argument: content\.$/);
    const started=await tool.call('startup',{},'native',key());assert.match(text(started),/^Startup complete/);
    assert.equal(decode(await tool.call('status',{memoir:'memoir'},'native',key())).memoir,'memoir');
  }finally{f.e.close();}
});
// Retired shared-Store workflow; native unit owners retain current protection assertions.


test('system pages teach every command: the catalog names it and its teaching page explains it',()=>{
  const pages=new Map(loadSystem().map(p=>[p.name,p.body]));
  const f=instance();try{
    const listed=new MemoryBridge(f.e,f.a.token,true).list().map(t=>t.name);
    const commands=new Set([...listed,...accountCommandNames,'help']);
    assert.deepEqual([...commands].filter(c=>!commandTeaching[c]),[]);
    assert.deepEqual(Object.keys(commandTeaching).filter(c=>!commands.has(c)),[]);
    for(const command of commands){
      assert.ok(['commands','commands-contribute','commands-inspect'].some(name=>pages.get(name)!.includes('`'+command+'(')),`commands page lists ${command}`);
      assert.ok(pages.get(commandTeaching[command])!.includes('`'+command),`${commandTeaching[command]} teaches ${command}`);
    }
  }finally{f.e.close();}
});


test('the wrapper teaches and opens a real sealed archive while a local worker without archives gets no archive schema',async()=>{
  const f=instance();let unit:ReturnType<typeof createUnitEngine>|undefined;
  try{
    const raw=releasedStorage(),scope=raw.m.guidance,root=raw.store.get(scope)!.data.index;
    const source='s_'+'7'.repeat(32);raw.store.put(row('source',source,scope,{description:'Fictional archived policy',content:'Retain qualified testimony as historical evidence.',captured:raw.at,origin:raw.owner.account},raw.owner.account));
    const rows=(table:'records'|'events')=>raw.store.db.prepare(`SELECT * FROM ${table} WHERE memoir=? ORDER BY ${table==='records'?'id':'seq'}`).all(scope).map(r=>storedRow<any>(raw.store.db,r));
    const archiveSeed={memoir:raw.m.memoir,ordinaryRoot:raw.m.index,editorScope:raw.m.manager,editorRoot:raw.store.get(raw.m.manager)!.data.index,
      archives:[{scope,root,kind:'guidance' as const,records:rows('records'),history:raw.store.db.prepare('SELECT seq,revision,memoir,page,reason FROM history_order WHERE memoir=? ORDER BY seq').all(scope) as any,events:rows('events')}]};raw.store.close();
    unit=createUnitEngine(join(realpathSync(f.dir),'archive-unit'),'Fictional archived workshop',key(),{archiveSeed});
    const reader=unit.engine.createCredential(unit.unit.memoir,'Fictional reader','ordinary');
    const bridge=new MemoryBridge(unit.engine,reader.token),tool=new MemoirTool({list:async()=>({tools:bridge.list()}),call:(name,args,context,id)=>bridge.callAsync(name,args,context,id)}),context=key();
    const call=async(command:string,args:any={})=>{const result=await tool.call(command,args,context,key());assert.equal(result.isError,undefined,`${command}: ${text(result)}`);return result;};
    await call('startup');
    const help=decode(await call('help',{command:'archives'}));assert.deepEqual(help.teaching,{memoir:'system',page:'history-versions'});assert.ok(help.arguments.archive);
    const listed=decode(await call('archives',{memoir:'memoir',archive:'report-guidance'}));assert.equal(listed.pages[0].page,'index');assert.match(listed.pages[0].snapshot,/^r-/);
    const next=listed.pages[0].nextRead;
    const history=await call(next.operation,{memoir:'memoir',...next.arguments});assert.match(text(history),/historical/);assert.doesNotMatch(text(history),/\b[mp]_[a-f0-9]{32}\b/);
    const retained=decode(await call('source_read',{memoir:'memoir',archive:'report-guidance',source:handleFor(unit.engine.store,'s',source)}));assert.equal(retained.content,'Retain qualified testimony as historical evidence.');assert.equal(retained.citableHere,false);
    const restricted=unit.engine.createCredential(unit.unit.memoir,'Restricted fictional reader','ordinary',[unit.unit.memoir]),restrictedContext=key();
    const restrictedBridge=new MemoryBridge(unit.engine,restricted.token),restrictedTool=new MemoirTool({list:async()=>({tools:restrictedBridge.list()}),call:(name,args,context,id)=>restrictedBridge.callAsync(name,args,context,id)});
    assert.equal((await restrictedTool.call('startup',{},restrictedContext,key())).isError,undefined);
    const restrictedList=await restrictedTool.call('archives',{memoir:'memoir'},restrictedContext,key());assert.equal(restrictedList.isError,undefined);assert.deepEqual(decode(restrictedList).archives,[]);
    for(const [command,args] of [['archives',{memoir:'memoir',archive:'report-guidance'}],['source_read',{memoir:'memoir',archive:'report-guidance',source:handleFor(unit.engine.store,'s',source)}]] as const){
      const refused=await restrictedTool.call(command,args,restrictedContext,key());assert.equal(refused.isError,true);assert.match(text(refused),/unavailable/);assert.doesNotMatch(text(refused),/Retain qualified testimony as historical evidence/);
    }
    const plain=worker(f.e,f.m.memoir),local=workerTools(f.e,plain.token,'report');
    assert.ok(!local.some(t=>t.name==='archives'));
    for(const command of ['history_read','source_read','task_inspect'])assert.equal((local.find(t=>t.name===command)!.parameters as any).properties.archive,undefined);
    const maximal=workerTools(undefined,'','report');assert.ok(maximal.some(t=>t.name==='archives'));
    assert.ok((maximal.find(t=>t.name==='history_read')!.parameters as any).properties.archive);
    unit.engine.fund(unit.unit.memoir,100000,key());const archived=worker(unit.engine,unit.unit.memoir),capable=workerTools(unit.engine,archived.token,'report');
    assert.ok(capable.some(t=>t.name==='archives'));assert.ok((capable.find(t=>t.name==='history_read')!.parameters as any).properties.archive);
  }finally{unit?.engine.close();f.e.close();}
});
