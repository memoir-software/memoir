import {commandsClient,mcpClient} from './direct-client.ts';
import {setupUnit} from './native-helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {Engine} from '../src/engine/core.ts';
import {seedRead} from './readership-fixture.ts';
import {fixtureScribe} from '../tools/fixture-scribe.ts';
import {row,digest} from '../src/store.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {runAccountCommand} from '../src/account-commands.ts';
import {contextIdFromText} from '../src/context-id.ts';
import type {Page} from '../src/pages.ts';

function fixture(now?:()=>string){
  const native=setupUnit(now,{title:'Fictional Garden',systemPages:loadSystem()}),{e,m}=native,dir=native.root,a=e.createAccount(m.memoir,'Fictional Reader');
  const add=(id:string,parent:string|null,body='Fictional page content.',links:Page['links']=[],memoir=m.memoir)=>{
    const p:Page={id,memoir,parent,title:id,name:id.toLowerCase(),body,links,requires:[],revision:crypto.randomUUID(),updated:'2026-01-01T00:00:00Z'};
    e.store.put(row('page',id,memoir,p));e.store.put(row('revision','rev_'+crypto.randomUUID(),memoir,{page:p,reason:'fictional'},'',id));return p;
  };
  // These check the custom-UI contract, which asks for stable IDs.
  const call=(command:string,args:Record<string,unknown>={},token=a.token)=>{
    if(['memoirs','structure','page_view','reading_sample'].includes(command))args={ids:true,...args};
    const result=runAccountCommand(e,{name:'memoir',credential:token},command,args);return {error:'isError' in result&&result.isError,value:JSON.parse(result.content[0].text)};
  };
  return {e,m,a,owner:native.owner,add,call,close(){e.close();rmSync(dir,{recursive:true,force:true});}};
}

test('structure is breadth first, counts complete descendants, and paginates exactly within depth',()=>{
  const f=fixture();try{
    f.add('p_a',f.m.index);f.add('p_b',f.m.index);f.add('p_aa','p_a');f.add('p_ab','p_a');f.add('p_aaa','p_aa');
    const first=f.call('structure',{depth:2,limit:2}).value;
    assert.equal(first.root.descendantCount,5);assert.equal(first.root.childCount,2);
    assert.deepEqual(first.nodes.map((n:any)=>[n.id,n.depth]),[[f.m.index,0],['p_a',1]]);
    assert.equal(first.nodes[1].descendantCount,3);assert.equal(first.truncated.nodeBudget,true);
    const second=f.call('structure',{depth:2,limit:2,cursor:first.next}).value;
    assert.deepEqual(second.nodes.map((n:any)=>n.id),['p_b','p_aa']);assert.equal(second.truncated.depth,true);
    const third=f.call('structure',{depth:2,limit:2,cursor:second.next}).value;
    assert.deepEqual(third.nodes.map((n:any)=>n.id),['p_ab']);assert.equal(third.next,null);
    const focused=f.call('structure',{root:'p_aa',depth:0}).value;
    assert.deepEqual(focused.breadcrumbs.map((n:any)=>n.id),[f.m.index,'p_a']);
    assert.equal(focused.nodes.length,1);assert.equal(focused.truncated.depth,true);assert.equal(focused.next,null);
  }finally{f.close();}
});

test('cursor binding, changed revisions and hard argument bounds are explicit refusals',()=>{
  const f=fixture();try{
    f.add('p_a',f.m.index);const first=f.call('structure',{limit:1}).value;
    for(const args of [{depth:9},{limit:201},{limit:0},{root:'x'.repeat(257)},{cursor:'bad'},
      {root:'p_a',cursor:first.next},{depth:1,cursor:first.next}])assert.equal(f.call('structure',args).error,true);
    f.add('p_b',f.m.index);assert.equal(f.call('structure',{cursor:first.next}).value.error,'stale_cursor');
    const tampered=Buffer.from(JSON.stringify({...JSON.parse(Buffer.from(first.next,'base64url').toString()),revision:f.call('structure').value.contentRevision,offset:1e9})).toString('base64url');
    assert.equal(f.call('structure',{cursor:tampered}).value.error,'invalid_cursor');
  }finally{f.close();}
});

test('one page preserves Markdown and resolves canonical local links, including renamed and legacy bindings',()=>{
  const f=fixture();try{
    f.add('p_local',f.m.index);const other={memoir:'absent-ordinary',index:'absent-index'};
    f.add('p_retired',f.m.index);const retired=f.e.store.get('p_retired')!;retired.state='retired';f.e.store.put(retired);
    const body='An emoji 🌳 and useful context.\n\n`[[example]]`\n\n→ [[old-name]]\n\n[[outside]]\n\n[[retired]]\n\n```\n[[code]]\n```';
    f.add('p_view',f.m.index,body,[{target:'not-real',door:false},{target:'p_local',door:true},{target:other.index,door:false},{target:'p_retired',door:false},{target:'not-real',door:false}]);
    const result=f.call('page_view',{page:'p_view'}).value;
    assert.equal(result.markdown,'# p_view\n\n'+body+'\n');assert.equal(result.links.length,3);
    assert.deepEqual(result.links.map((l:any)=>l.target?.id??null),['p_local',null,null]);
    for(const link of result.links)assert.equal(result.markdown.slice(link.start,link.end),link.text);
    assert.equal(result.links[0].door,true);assert.doesNotMatch(JSON.stringify(result),new RegExp(other.index));
    assert.equal(result.page.descendantCount,0);
  }finally{f.close();}
});

test('account scope excludes foreign, private auxiliary, retired and revoked records',()=>{
  const f=fixture();try{
    const foreign=setupUnit(undefined,{title:'Separate foreign memoir'});foreign.e.close();
    const privateIndex=f.e.memoir(f.m.editor).data.index;
    for(const page of [foreign.m.index,privateIndex,'sys_reading']){
      assert.equal(f.call('page_view',{page}).value.error,'unavailable');assert.equal(f.call('structure',{root:page}).value.error,'unavailable');
    }
    assert.equal(f.call('structure',{memoir:f.m.editor}).value.error,'memoir_unavailable');
    assert.equal(f.call('structure',{memoir:'memoir-editor-memory',root:privateIndex},f.owner.token).value.memoir.id,f.m.editor);
    assert.equal(f.call('page_view',{memoir:'memoir',page:foreign.m.index},f.owner.token).value.error,'unavailable');
    rmSync(foreign.root,{recursive:true,force:true});
    const credential=f.e.store.get(digest(f.a.token))!;credential.data.memoirs=[];f.e.store.put(credential);
    assert.equal(f.call('structure').value.error,'unavailable');
    credential.state='revoked';f.e.store.put(credential);assert.equal(f.call('structure').value.error,'unavailable');
  }finally{f.close();}
});

test('deep breadcrumbs, large metadata and exceptional page bodies have visible bounds',()=>{
  const f=fixture();try{
    let parent=f.m.index;for(let i=0;i<70;i++){const id='p_deep_'+i;f.add(id,parent);parent=id;}
    const deep=f.call('structure',{root:parent,depth:8}).value;
    assert.equal(deep.breadcrumbs.length,64);assert.equal(deep.breadcrumbsTruncated,true);
    const p=f.add('p_long',f.m.index,'x'.repeat(262145));p.title='T'.repeat(1100);p.name='n'.repeat(1100);f.e.store.put(row('page',p.id,p.memoir,p));
    const long=f.call('structure',{root:p.id}).value.root;assert.equal(long.title.length,1024);assert.equal(long.titleTruncated,true);
    assert.equal(f.call('page_view',{page:p.id}).value.error,'page_too_large');
    f.add('p_enormous',f.m.index,'x'.repeat(2100000));assert.equal(f.call('page_view',{page:'p_enormous'}).value.error,'page_too_large');
  }finally{f.close();}
});

test('wide structure reads only indexed topology and bounded metadata; no bodies, writes or sessions',t=>{
  const f=fixture();try{
    f.e.store.transaction(()=>{for(let i=0;i<10000;i++)f.add('p_wide_'+String(i).padStart(5,'0'),f.m.index,'NEVER_LOAD_PROSE '+ 'x'.repeat(i<10?100000:50));});
    const sessionsBefore=f.e.store.list('session').length,before=f.e.store.writes,sql:string[]=[],exec:string[]=[];let operations=0;
    const original=f.e.store.db.prepare.bind(f.e.store.db),originalExec=f.e.store.db.exec.bind(f.e.store.db);
    t.mock.method(f.e.store.db,'prepare',(query:string)=>{sql.push(query);assert.ok(!/SELECT\s+(?:p\.)?\*.*kind='page'|SELECT data FROM records/i.test(query));return new Proxy(original(query),{get(target,key){const value=Reflect.get(target,key);return typeof value!=='function'?value:(...args:unknown[])=>{if(['get','all','iterate'].includes(String(key)))operations++;return Reflect.apply(value,target,args);};}});});
    t.mock.method(f.e.store.db,'exec',(query:string)=>{exec.push(query);return originalExec(query);});
    const get=f.e.store.get.bind(f.e.store);t.mock.method(f.e.store,'get',(id:string)=>{assert.ok(!id.startsWith('p_'),'no page fetched through full-record store API');return get(id);});
    const started=performance.now(),result=f.call('structure',{limit:12,depth:2}).value,ms=performance.now()-started;
    assert.equal(result.root.descendantCount,10000);assert.equal(result.nodes.length,12);assert.ok(result.next.length<512);
    assert.ok(operations<40,`including availability gates, ${operations} executed statements follow returned nodes, not memoir width`);
    const topology=sql.find(q=>q.includes('SELECT id,json_extract'))!;
    const instructions=original('EXPLAIN '+topology).all(f.m.memoir);
    assert.ok(!instructions.some(r=>r.opcode==='Column'&&r.p2===7),'topology never reads records.data column; expression index covers parent');
    assert.doesNotMatch(JSON.stringify(result),/NEVER_LOAD_PROSE/);assert.equal(f.e.store.writes,before);
    assert.ok(exec.includes('BEGIN'));assert.ok(!exec.some(s=>s.includes('IMMEDIATE')));
    assert.equal(original("SELECT count(*) n FROM records WHERE kind='session'").get()!.n,sessionsBefore);
    t.diagnostic(`10,001 active pages: ${operations} executed statements (${sql.length} prepared), ${JSON.stringify(result).length} response characters, ${ms.toFixed(1)} ms (diagnostic, not a timing assertion)`);
  }finally{t.mock.restoreAll();f.close();}
});

test('human/AI parity over /v1/commands and the Memoir MCP client, help discovery and inspection grants no page credit',async()=>{
  const f=fixture(()=> '2026-10-21T12:00:00.000Z');f.e.installSystem(loadSystem());f.add('p_unread',f.m.index);
  const server=createMemoryService(f.e);server.listen(0,'127.0.0.1');await once(server,'listening');
  const commands=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,ui=commandsClient(commands,f.a.token),mcp=await mcpClient(commands,f.a.token);
  // A person's UI calls without a context; an AI calls through the Memoir MCP client.
  const call=async(command:string,args={},context?:string)=>{
    if(!context&&command!=='startup'){
      const r=await ui.post({operation:'command',contract:await ui.contract(),alias:'memoir',input:{command,arguments:args}});return (await r.json() as any).result.result;
    }
    const r=await fetch(mcp.endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${mcp.token}`},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'memoir',arguments:{command,arguments:args,...(context?{context}:{})}}})});
    return (await r.json() as any).result;
  };
  try{
    const sessionsBefore=f.e.store.list('session').length,human=await call('page_view',{page:'p_unread'});assert.equal(f.e.store.list('session').length,sessionsBefore);
    const startup=await call('startup'),context=contextIdFromText(startup.content[0].text)!;
    const before=f.e.store.db.prepare('SELECT * FROM credits').all();
    assert.deepEqual(await call('page_view',{page:'p_unread'},context),human);
    assert.deepEqual(await call('structure',{},context),await call('structure'));
    // Exactly one eligible session now. A fresh human sample neither creates an AI
    // session nor changes the pages delivered to it.
    const sample=await call('reading_sample',{page:'index'});
    assert.equal(JSON.parse(sample.content[0].text).scope,'mine');
    assert.deepEqual(await call('reading_sample',{page:'index'},context),sample);
    assert.deepEqual(f.e.store.db.prepare('SELECT * FROM credits').all(),before);
    assert.ok(JSON.parse((await call('help',{command:'structure'},context)).content[0].text).arguments.limit);
  }finally{await mcp.close();await new Promise<void>(r=>{server.close(()=>r());server.closeAllConnections();});f.close();}
});


test('owner structure and member self-readership retain weighted local AI reads and explicit unknown coverage',()=>{
  const f=fixture(()=> '2026-10-21T12:00:00.000Z');try{
    const owner=f.owner;
    f.add('p_branch',f.m.index);f.add('p_leaf','p_branch');
    const now=f.e.now(),expected=1+2**(-40/30);
    const current=f.e.contexts.open(f.a.token,'fictional-context').session,old=f.e.contexts.open(f.a.token,'old-context').session;
    const internal=f.e.tasks.start(fixtureScribe(f.e,f.m.memoir,{assignment:'Fictional metric classification only.'}).task,'internal-context',crypto.randomUUID()).session;
    const oldAt=new Date(Date.parse(now)-40*86400000).toISOString();
    // Real native session identities; only the metric's old start timestamp
    // and selected delivery observations are synthetic. Setup index credit stays.
    f.e.store.db.prepare("UPDATE events SET at=? WHERE subject=? AND type='session_started'").run(oldAt,old);
    seedRead(f.e.store,f.m.memoir,'p_branch',current,now);
    seedRead(f.e.store,f.m.memoir,'p_branch',current,now);
    seedRead(f.e.store,f.m.memoir,'p_branch',internal,now,true);
    seedRead(f.e.store,f.m.memoir,'p_leaf',current,now);
    seedRead(f.e.store,f.m.memoir,'p_branch',old,oldAt);
    f.e.store.db.prepare('INSERT OR REPLACE INTO config(key,value) VALUES(?,?)').run(`usage-since:${f.m.memoir}`,now);
    const writes=f.e.store.writes,sessions=f.e.store.list('session').length;
    const view=f.call('structure',{depth:1},owner.token).value;
    assert.equal(view.nodes.find((n:any)=>n.id==='p_branch').readership.score,expected);
    assert.equal(view.root.readership.score,0);
    assert.equal(view.nodes.length,2,'no hidden descendants materialized for usage');
    assert.deepEqual(view.readActivity.decay,{kind:'exponential',halfLifeDays:30});
    assert.equal(view.readActivity.asOf,now);
    assert.equal(view.readActivity.available,true);
    assert.equal(view.readActivity.includesRequiredPreparation,true);
    assert.equal(view.readActivity.humanPageViewsRecorded,false);
    assert.equal(view.readActivity.metric,'external_ai_contexts');
    assert.equal(view.readActivity.reference,f.m.index);
    assert.equal(view.nodes[1].readership.reach,null);
    assert.doesNotMatch(JSON.stringify(view),/fictional-context|internal-context|internalReads|externalContexts|page-day/);
    const first=f.call('structure',{depth:1,limit:1},owner.token).value;
    const next=f.call('structure',{depth:1,limit:1,cursor:first.next},owner.token).value;
    assert.equal(next.nodes[0].readership.score,expected);
    assert.equal(next.root.readership.score,0);
    assert.equal(f.e.store.writes,writes);assert.equal(f.e.store.list('session').length,sessions);
    const ordinary=f.call('structure').value;
    assert.equal(ordinary.readActivity.scope,'mine');
    assert.equal(ordinary.nodes.find((n:any)=>n.id==='p_branch').readership.score,expected);
    assert.equal(view.readActivity.scope,'memoir');
    const ownerOnly=f.call('structure',{scope:'mine'},owner.token).value;
    assert.equal(ownerOnly.nodes.find((n:any)=>n.id==='p_branch').readership.score,0);
    f.e.store.db.prepare("DELETE FROM events WHERE type='session_started'").run();
    const unknown=f.call('structure',{},owner.token).value;
    assert.equal(unknown.readActivity.available,false);assert.ok(unknown.nodes.every((n:any)=>n.readership.score===null));
    const other={memoir:f.m.editor,index:f.e.memoir(f.m.editor).data.index};
    assert.equal(f.call('structure',{root:other.index},owner.token).value.error,'unavailable');
    const credential=f.e.store.get(digest(owner.token))!;credential.state='revoked';f.e.store.put(credential);
    assert.equal(f.call('structure',{},owner.token).value.error,'unavailable');
  }finally{f.close();}
});

test('account telemetry filters group membership and start dates before counting and sampling',()=>{
  const f=fixture(()=> '2026-10-21T12:00:00.000Z');
  try{
    const {memoir,index,editor}=f.m;
    const branch=f.add('p_branch',index),mine=f.add('p_first',branch.id),other=f.add('p_second',index);
    const second=f.e.createAccount(memoir,'Second fictional reader');
    const firstSession=f.e.contexts.open(f.a.token,'first-test-context').session;
    const secondSession=f.e.contexts.open(second.token,'second-test-context').session;
    const old='2026-07-01T12:00:00.000Z',now=f.e.now();
    for(const session of [firstSession,secondSession]){
      const record=f.e.store.get(session)!;
      record.data.readingGroup='retained-shared-context';
      f.e.store.put(record);
    }
    f.e.store.db.prepare("UPDATE events SET at=? WHERE subject=? AND type='session_started'").run(old,secondSession);
    seedRead(f.e.store,memoir,mine.id,firstSession,now);
    seedRead(f.e.store,memoir,other.id,secondSession,old);
    seedRead(f.e.store,memoir,index,secondSession,old);
    const privateIndex=f.e.memoir(editor).data.index;
    // Existing credits can point beyond the home memoir. Samples return only active home pages.
    seedRead(f.e.store,memoir,privateIndex,firstSession,now);
    const retired=f.add('p_retired',index),retiredRecord=f.e.store.get(retired.id)!;
    retiredRecord.state='retired';f.e.store.put(retiredRecord);
    seedRead(f.e.store,memoir,retired.id,firstSession,now);
    const writes=f.e.store.writes,sessionCount=f.e.store.list('session').length;
    const own=f.call('structure',{reference:mine.id}).value;
    assert.equal(own.readActivity.earliestIncludedContext,now);
    assert.equal(own.readActivity.referenceScore,1);
    assert.equal(own.nodes.find((n:any)=>n.id===other.id).readership.contexts,0);
    assert.equal(f.call('structure',{scope:'memoir'}).value.error,'unavailable');
    assert.equal(f.call('reading_sample',{scope:'memoir'}).value.error,'unavailable');
    assert.equal(f.call('reading_sample',{scope:'mine',page:other.id}).value.nodes.length,0);
    assert.equal(f.call('reading_sample',{page:privateIndex}).value.error,'unavailable');
    assert.equal(f.call('reading_sample',{page:retired.id}).value.error,'unavailable');
    const expected=[
      {id:index,title:f.e.page(index).title,parent:null,delivered:false},
      {id:branch.id,title:branch.title,parent:index,delivered:false},
      {id:mine.id,title:mine.title,parent:branch.id,delivered:true}
    ];
    const sample=f.call('reading_sample',{page:mine.name}).value;
    assert.deepEqual(sample,{format:'memoir-reading-sample-1',scope:'mine',nodes:expected,truncated:false,readingCredit:false});
    assert.deepEqual(f.call('reading_sample',{ids:false}).value.nodes.map((n:any)=>n.page),
      [f.e.page(index).name,branch.name,mine.name]);
    const theirs=f.call('reading_sample',{},second.token).value;
    assert.deepEqual(theirs.nodes.map((n:any)=>[n.id,n.delivered]),[[index,true],[other.id,true]]);
    assert.deepEqual(f.call('reading_sample',{scope:'mine'},f.owner.token).value.nodes,[]);
    const all=f.call('reading_sample',{page:mine.id},f.owner.token).value;
    assert.equal(all.scope,'memoir');assert.equal(all.nodes.filter((n:any)=>n.delivered).length,3);
    assert.doesNotMatch(JSON.stringify(all),/retained-shared-context|test-context|p_retired/);
    assert.equal(f.e.store.writes,writes);assert.equal(f.e.store.list('session').length,sessionCount);
    const newer=f.e.contexts.open(f.a.token,'newer-orb-context').session;
    const recent='2026-10-22T06:30:00.000Z';
    f.e.store.db.prepare("UPDATE events SET at=? WHERE subject=? AND type='session_started'").run(recent,newer);
    seedRead(f.e.store,memoir,branch.id,newer,recent);
    seedRead(f.e.store,memoir,index,newer,recent);
    for(const page of [index,branch.id,index])f.e.store.event(memoir,'fiction','private',newer,'page_delivered',{page},recent);
    assert.deepEqual(f.e.readingHistoryForAccount(f.a.token).sessions,[
      {startedAt:recent,ordered:true,pages:[index,branch.id]},
      {startedAt:now,ordered:false,pages:[mine.id]},
    ]);
    const first=f.e.readingHistoryForAccount(f.a.token,{limit:1});
    assert.ok(first.next);assert.deepEqual(first.sessions.map(s=>s.startedAt),[recent]);
    const earlier=f.e.readingHistoryForAccount(f.a.token,{limit:1,before:first.next!});
    assert.equal(earlier.next,null);assert.deepEqual(earlier.sessions.map(s=>s.startedAt),[now]);
    assert.throws(()=>f.e.readingHistoryForAccount(second.token,{before:first.next!}),/invalid_cursor/);
    assert.deepEqual(f.e.readingHistoryForAccount(f.owner.token).sessions,[]);
    const ownerSession=f.e.contexts.open(f.owner.token,'owner-orb-context').session;
    seedRead(f.e.store,memoir,other.id,ownerSession,now);
    assert.deepEqual(f.e.readingHistoryForAccount(f.owner.token).sessions,[{startedAt:now,ordered:false,pages:[other.id]}]);
    assert.ok(f.e.readingHistoryForAccount(f.a.token).sessions.every(history=>!history.pages.includes(other.id)));
    const credential=f.e.store.get(digest(f.a.token))!;credential.state='revoked';f.e.store.put(credential);
    assert.equal(f.call('reading_sample').value.error,'unavailable');
  }finally{f.close();}
});

test('a large sampled tree keeps a connected, bounded prefix and labels omitted pages',()=>{
  const f=fixture();
  try{
    const session=f.e.contexts.open(f.a.token,'one-broad-session').session;
    for(let i=0;i<210;i++){
      const page=f.add('p_'+String(i).padStart(3,'0'),f.m.index);
      seedRead(f.e.store,f.m.memoir,page.id,session,f.e.now());
    }
    const sample=f.call('reading_sample').value;
    assert.equal(sample.truncated,true);assert.equal(sample.nodes.length,200);
    assert.equal(sample.nodes[0].id,f.m.index);
    assert.ok(sample.nodes.slice(1).every((n:any)=>n.parent===f.m.index&&n.delivered));
    assert.ok(!sample.nodes[0].delivered);
  }finally{f.close();}
});
