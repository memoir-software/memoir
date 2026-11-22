import {setup as nativeSetup} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {contextIdFromText} from '../src/context-id.ts';
import {row,digest} from '../src/store.ts';
import {deliver} from '../src/engine/messages.ts';
import {repeatableRead} from '../src/command-api.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {createClientMcp} from '../src/client-mcp.ts';

/** One native ordinary memoir with distinct addressed participants. A UI
 * calls the server's /v1/commands with only its token; an AI reaches the same
 * server through the Memoir MCP client and its context ID. */
async function fixture(){
  const native=nativeSetup(undefined,{systemPages:loadSystem(),title:'Fictional team workshop'}),{e,m:team}=native;
  const a=e.createAccount(team.memoir,'Alice'),b=e.createAccount(team.memoir,'Bob'),owner=native.a;
  // Distinct participants share one native unit.
  const personal=team,pa=e.createAccount(team.memoir,'Alice private');
  const server=createMemoryService(e);server.listen(0,'127.0.0.1');await once(server,'listening');
  const commands=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  const post=(token:string,body:unknown,headers:Record<string,string>={})=>fetch(commands,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`,...headers},body:JSON.stringify(body)});
  const contract=async(token:string)=>{const {api,teaching,version}=(await (await post(token,{operation:'contract'})).json() as any).result;return {api,teaching,version};};
  /** The UI path: one account command over /v1/commands, without a context. */
  const ui=async(token:string,command:string,args?:unknown,context?:string)=>{
    const r=await post(token,{operation:'command',contract:await contract(token),alias:'memoir',input:{command,...(context?{context}:{}),...(args?{arguments:args}:{})}});
    const body=await r.json() as any;assert.equal(r.status,200,JSON.stringify(body));
    const result=body.result.result;return {isError:!!result.isError,text:result.content[0].text as string,json:()=>JSON.parse(result.content[0].text)};
  };
  /** The AI path: one Memoir MCP client per credential, as a host uses it. */
  const clients=new Map<string,MemoirClient>(),client=(token:string)=>{
    if(!clients.has(token))clients.set(token,new MemoirClient([{name:'memoir',backend:new HttpCommandBackend(commands,token)}]));return clients.get(token)!;};
  const call=async(token:string,command:string,args?:unknown,context?:string)=>{
    if(context===undefined&&command!=='startup')return ui(token,command,args);
    const result=await client(token).call({command,...(context?{context}:{}),...(args?{arguments:args as Record<string,unknown>}:{})});
    const text=result.content.map((c:any)=>c.text).join('\n');return {isError:!!result.isError,text,json:()=>JSON.parse(result.content[0].text)};
  };
  /** The server's context ID behind a Memoir MCP client context. */
  const serverContext=(token:string,context:string):string=>(client(token) as any).contexts.get(context).contexts.get('memoir');
  const stop=()=>new Promise<void>(resolve=>{for(const c of clients.values())c.close();server.close(()=>{e.close();resolve();});server.closeAllConnections();});
  return {e,team,a,b,owner,personal,pa,commands,post,contract,call,ui,serverContext,stop};
}
const sessions=(e:Engine)=>e.store.list('session').length;

test('a recipient reads the complete message without handling it or opening its sender task',async()=>{
 const f=await fixture();try{
  const content='Please choose a delivery plan.\n\n'+('Long explanation with Unicode é🖨️. '.repeat(90))+
    '\nLiteral digest: '+'a'.repeat(64)+'\nArtifact: libfile_'+'b'.repeat(32)+'\nPage notation: p_'+'c'.repeat(32);
  const task='task_'+'d'.repeat(32);
  f.e.store.put(row('task',task,f.team.memoir,{role:'editor',assignment:'PRIVATE EDITOR WORK'},'editor:'+f.team.memoir));
  const message=deliver(f.e,{memoir:f.team.memoir,sender:'editor:'+f.team.memoir,recipient:f.a.account,text:content,task});
  const before=sessions(f.e),box=(await f.call(f.a.token,'inbox')).json(),handle=box.messages.items[0].id;
  assert.match(handle,/^m-/);assert.notEqual(box.messages.items[0].title,content);
  const result=await f.call(f.a.token,'message_read',{message:handle});assert.equal(result.isError,false,result.text);
  assert.deepEqual(result.json(),{message:handle,status:'pending',from:'editor:memoir',content});
  assert.equal((await f.call(f.a.token,'message_read',{message,ids:true})).json().content,content);
  assert.equal(sessions(f.e),before,'token-only message reading creates no context');
  assert.equal(f.e.store.get(message)!.state,'pending');
  assert.equal((await f.call(f.a.token,'monitor',{view:'task',id:task})).isError,true,'the sender task stays private');
  const context=contextIdFromText((await f.call(f.a.token,'startup')).text);
  const reader=f.e.contexts.open(f.a.token,f.serverContext(f.a.token,context!)).token,credits=JSON.stringify(f.e.preparationStatus(reader,f.team.index));
  assert.deepEqual((await f.call(f.a.token,'message_read',{message:handle},context)).json(),result.json());
  assert.equal(JSON.stringify(f.e.preparationStatus(reader,f.team.index)),credits);
  assert.ok((await f.call(f.a.token,'help',{command:'message_read'},context)).json().arguments.message);
  await f.call(f.a.token,'message_done',{message:handle});
  assert.equal((await f.call(f.a.token,'inbox')).json().messages.count,0);
  assert.deepEqual((await f.call(f.a.token,'message_read',{message:handle})).json(),{...result.json(),status:'done'});
  assert.equal(repeatableRead({command:'message_read',arguments:{message:handle}}),true);
  const mcp=createClientMcp(new MemoirClient([{name:'team',backend:new HttpCommandBackend(f.commands,f.a.token)}]));
  const call=async(command:string,args:any={},context?:string)=>
    (await mcp({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'memoir',arguments:{command,arguments:args,...(context?{context}:{})}}})).result;
  const started=await call('startup'),gc=contextIdFromText(started.content.map((x:any)=>x.text).join('\n'));
  const viaMcpClient=await call('message_read',{memoir:'team',message:handle},gc);
  assert.equal(viaMcpClient.isError,undefined,JSON.stringify(viaMcpClient));
  assert.equal(JSON.parse(viaMcpClient.content[0].text).content,content);
  assert.ok(JSON.parse((await call('help',{memoir:'team',command:'message_read'},gc)).content[0].text).arguments.message);
 }finally{await f.stop();}
});

test('message detail follows the recipient credential, not memoir readership or ownership',async()=>{
 const f=await fixture();try{
  const message=deliver(f.e,{memoir:f.team.memoir,sender:'editor:'+f.team.memoir,recipient:f.a.account,text:'For Alice only.'});
  for(const token of [f.b.token,f.owner.token,f.pa.token]){
    assert.equal((await f.call(token,'message_read',{message})).json().error,'unavailable');
  }
  for(const kind of ['outcome','developer-notice']){
    const other=deliver(f.e,{memoir:f.team.memoir,sender:'editor:'+f.team.memoir,recipient:f.a.account,text:'Not an account message',kind:kind as any});
    assert.equal((await f.call(f.a.token,'message_read',{message:other})).json().error,'unavailable');
  }
  assert.equal((await f.call(f.a.token,'message_read',{message:f.team.index})).json().error,'unavailable');
  assert.equal((await f.call(f.a.token,'message_read',{message:'absent'})).json().error,'unavailable');
  const a=f.e.store.get(f.a.account)!;a.state='revoked';f.e.store.put(a);
  const refused=await f.post(f.a.token,{operation:'command',contract:await f.contract(f.b.token),alias:'memoir',input:{command:'message_read',arguments:{message}}});
  assert.equal(refused.status,401,'the participant lost its authority');
  assert.doesNotMatch(await refused.text(),/For Alice only/);
 }finally{await f.stop();}
});
// Live disk and database sizes can change between two reads while anything
// writes (#659), so storage compares its figures' presence, not their values.
const stable=(value:any)=>{const {observedAt:_o,storage,...rest}=value;
  return storage?{...rest,storage:{...storage,disk:storage.disk&&Object.keys(storage.disk),database:storage.database&&Object.keys(storage.database)}}:rest;};

test('a UI calls account commands and exports with only its token: no context, session or reading credit',async()=>{
  const f=await fixture();try{
    // An existing AI context, whose reading credit must not move.
    const context=contextIdFromText((await f.call(f.a.token,'startup')).text)!;
    const reader=f.e.contexts.open(f.a.token,f.serverContext(f.a.token,context)).token;
    const before=sessions(f.e),credits=JSON.stringify(f.e.preparationStatus(reader,f.team.index)),readers=f.e.store.list('session').map(s=>[s.id,s.state,s.data]);
    const open=await f.ui(f.a.token,'monitor',{view:'open'});
    assert.equal(open.isError,false,open.text);assert.equal(open.json().format,'memoir-monitor-1');
    for(const [command,args] of [['inbox',{}],['memoirs',{}],['held',{}],['structure',{}],['page_view',{page:'index'}]] as const)
      assert.equal((await f.ui(f.a.token,command,args)).isError,false,command);
    const pages=await f.post(f.a.token,{operation:'current_pages'});
    assert.equal(pages.status,200);assert.equal((await pages.json() as any).result.format,'memoir-current-pages-1');
    const exported=await f.post(f.a.token,{operation:'readable_export'});
    assert.equal(exported.status,200);assert.match(await exported.text(),/"complete"/);
    assert.equal(sessions(f.e),before,'observation opens no reading session');
    assert.deepEqual(f.e.store.list('session').map(s=>[s.id,s.state,s.data]),readers,'no existing session changes');
    assert.equal(JSON.stringify(f.e.preparationStatus(reader,f.team.index)),credits,'observation grants no reading credit');
    // The schema is the one help gives an AI.
    assert.ok((await f.call(f.a.token,'help',{command:'monitor'},context)).json().arguments.view);
  }finally{await f.stop();}
});

test('an AI and a UI receive the same monitor answer, for owners and contributors alike',async()=>{
  const f=await fixture();try{
    for(const account of [f.a,f.owner]){
      const context=contextIdFromText((await f.call(account.token,'startup')).text)!,server=f.serverContext(account.token,context);
      const credited=f.e.store.list('session').find(s=>s.data.context===server)!;
      const readsBefore=JSON.stringify(f.e.preparationStatus(f.e.contexts.open(account.token,server).token,f.team.index));
      const ai=(await f.call(account.token,'monitor',{memoir:'memoir',view:'open'},context)).json(),ui=(await f.ui(account.token,'monitor',{view:'open'})).json();
      assert.deepEqual(stable(ai),stable(ui));
      assert.equal(JSON.stringify(f.e.preparationStatus(f.e.contexts.open(account.token,server).token,f.team.index)),readsBefore,'observation grants no reading credit');
      assert.equal(credited.state,'active');
    }
  }finally{await f.stop();}
});

test('large copies are not tool commands; unknown names, bad views and forged contexts are refused',async()=>{
  const f=await fixture();try{
    assert.equal((await f.ui(f.a.token,'monitor',{view:'open',ids:true})).json().memoir.id,f.team.memoir);
    // Large copies are command operations, not tool commands (D-542).
    const context=contextIdFromText((await f.call(f.a.token,'startup')).text);
    assert.equal(JSON.parse((await f.call(f.a.token,'current_pages',{memoir:'memoir'},context)).text).error,'unknown_command');
    assert.equal(JSON.parse((await f.ui(f.a.token,'monitor',{memoir:'other',view:'open'})).text).error,'memoir_unavailable');
    assert.equal(JSON.parse((await f.call(f.a.token,'monitor',{view:'request'})).text).error,'invalid_arguments');
    // A refused argument is named, with the schema and teaching, as for every other command.
    const missing=(await f.call(f.a.token,'monitor',{memoir:'memoir'})).json();
    assert.equal(missing.message,'These arguments do not match monitor. Nothing was done. Correct them using arguments and required below. Missing argument: view.');
    assert.deepEqual(missing.required,['view']);assert.deepEqual(missing.teaching,{memoir:'system',page:'commands-inspect'});assert.ok(missing.arguments.view);
    assert.match((await f.call(f.a.token,'monitor',{view:'everything'})).json().message,/below\. Invalid value for view\.$/);
    assert.match((await f.call(f.a.token,'monitor',{view:'open',extra:1})).json().message,/below\. Unexpected argument: extra\.$/);
    assert.match((await f.call(f.a.token,'idle_time',{minutes:'later',scope:'everyone'})).json().message,/below\. Invalid values for minutes, scope\.$/);
    assert.equal(JSON.parse((await f.ui(f.a.token,'monitor',{view:'open'},'c-zzzzzz')).text).error,'context_unknown');
  }finally{await f.stop();}
});

test('a revoked credential is refused by account commands and both export operations alike',async()=>{
  const f=await fixture();try{
    const message=deliver(f.e,{memoir:f.team.memoir,sender:'editor:'+f.team.memoir,recipient:f.b.account,text:'Previously addressed.'});
    const current=await f.contract(f.b.token);
    const credential=f.e.store.get(digest(f.b.token))!;credential.state='revoked';f.e.store.put(credential);
    for(const body of [{operation:'command',contract:current,alias:'memoir',input:{command:'message_read',arguments:{message}}},
      {operation:'command',contract:current,alias:'memoir',input:{command:'monitor',arguments:{view:'open'}}},
      {operation:'current_pages'},{operation:'readable_export'},{operation:'contract'}]){
      const refused=await f.post(f.b.token,body);assert.equal(refused.status,401,body.operation);assert.doesNotMatch(await refused.text(),/Previously addressed/);
    }
  }finally{await f.stop();}
});

test('current_pages and readable_export are ordinary account operations of /v1/commands',async()=>{
  const f=await fixture();try{
    const pages=await f.post(f.a.token,{operation:'current_pages'});
    assert.equal(pages.status,200);assert.equal((await pages.json() as any).result.memoir.id,f.personal.memoir);
    assert.equal((await (await f.post(f.a.token,{operation:'current_pages',memoir:f.team.memoir})).json() as any).result.memoir.id,f.team.memoir);
    for(const body of [{operation:'current_pages',connection:'personal'},{operation:'current_pages',memoir:7},{operation:'readable_export',memoir:7},{operation:'readable_export',params:{}}])
      assert.equal((await f.post(f.a.token,body)).status,400,JSON.stringify(body));
    const exported=await f.post(f.a.token,{operation:'readable_export',linkRoot:''});
    assert.equal(exported.status,200);assert.equal(exported.headers.get('content-type'),'application/vnd.memoir-readable-export-1');
    assert.match(await exported.text(),/"complete"/);
    assert.equal((await f.post('memoir1.not-json',{operation:'current_pages'})).status,401);
    assert.equal((await f.post(f.a.token,{operation:'current_pages'},{origin:'https://example.invalid'})).status,400,'browser origins are refused');
  }finally{await f.stop();}
});

test('a message to an account stays unprocessed, token-only, until its recipient marks it done',async()=>{
 const f=await fixture();try{
  const message=(id:string,recipient:string)=>f.e.store.put(row('message',id,f.team.memoir,{kind:'message',information:'FICTIONAL_PRIVATE_BACKGROUND',sender:'editor:'+f.team.memoir,recipient,replyRequired:false},'editor:'+f.team.memoir,'','pending'));
  message('question',f.owner.account);
  const startup=await f.call(f.owner.token,'startup');assert.match(startup.text,/1 unprocessed message/);assert.doesNotMatch(startup.text,/FICTIONAL_PRIVATE_BACKGROUND/);
  const combined=await new MemoirClient([{name:'owned',backend:new HttpCommandBackend(f.commands,f.owner.token)},{name:'ordinary',backend:new HttpCommandBackend(f.commands,f.a.token)}]).call({command:'startup'}).then(r=>({isError:!!r.isError,text:r.content.map((c:any)=>c.text).join('\n')}));assert.equal(combined.isError,true);assert.match(combined.text,/participant_conflict/);assert.doesNotMatch(combined.text,/FICTIONAL_PRIVATE_BACKGROUND/);
  assert.doesNotMatch((await f.call(f.a.token,'startup')).text,/unprocessed message/);
  const before=sessions(f.e);
  assert.equal((await f.call(f.a.token,'message_done',{message:'question'})).isError,true);
  assert.deepEqual((await f.call(f.owner.token,'message_done',{message:'question'})).json(),{message:'question',status:'done'});assert.equal(sessions(f.e),before);
  assert.doesNotMatch((await f.call(f.owner.token,'startup')).text,/unprocessed/);
  const inbox=(await f.call(f.owner.token,'inbox')).json();assert.equal(inbox.messages.count,0);assert.deepEqual(inbox.held,{count:0,items:[]});
 }finally{await f.stop();}
});

// Different ordinary memoirs now use separate native units and the coordinating
// client (memoir-client.test.ts / v04-unit-chains.test.ts). Retire the old
// same-Store multi-memoir aggregation story; keep recipient custody here.
test('held send, discard and listing follow only the addressed participant',async()=>{
 const f=await fixture();try{
  const context=f.e.contexts.open(f.pa.token,'private-held').session;
  const held=(id:string)=>f.e.store.put(row('held',id,f.team.memoir,{items:[],sources:[]},f.pa.account,context,'pending'));
  held('h-fictional1');held('h-fictional2');held('h-fictional3');
  for(const token of [f.a.token,f.b.token,f.owner.token]){
   assert.equal((await f.call(token,'held',{discard:'h-fictional1'})).json().error,'unavailable');
   assert.equal((await f.call(token,'held',{send:'h-fictional2'})).json().error,'unavailable');
   assert.equal((await f.call(token,'held')).json().count,0);
  }
  assert.deepEqual((await f.call(f.pa.token,'held',{discard:'h-fictional1'})).json(),{held:'h-fictional1',status:'discarded'});
  assert.deepEqual((await f.call(f.pa.token,'held',{send:'h-fictional2'})).json(),{held:'h-fictional2',batches:[],delivered:[]});
  const own=(await f.call(f.pa.token,'held')).json();assert.deepEqual(own.items.map((h:any)=>h.held),['h-fictional3']);
  assert.deepEqual(own.resolved.map((h:any)=>[h.held,h.status]).sort(),[['h-fictional1','discarded'],['h-fictional2','sent']]);
 }finally{await f.stop();}
});
test('inbox pagination keeps other participants messages and held batches private',async()=>{
 const f=await fixture();try{
  const message=(id:string,recipient:string)=>f.e.store.put(row('message',id,f.team.memoir,{kind:'message',information:`Fictional note ${id}.`,sender:'editor:'+f.team.memoir,recipient,replyRequired:false},'editor:'+f.team.memoir,'','pending'));
  message('m-team1',f.a.account);message('m-private',f.pa.account);message('m-team2',f.a.account);
  f.e.store.put(row('held','h-private',f.team.memoir,{items:[],sources:[]},f.pa.account,f.e.contexts.open(f.pa.token,'private-held').session,'pending'));
  const all=(await f.call(f.a.token,'inbox')).json();assert.equal(all.messages.count,2);assert.deepEqual(all.messages.items.map((m:any)=>m.id),['m-team1','m-team2']);assert.equal(all.held.count,0);
  const first=(await f.call(f.a.token,'inbox',{limit:1})).json(),rest=(await f.call(f.a.token,'inbox',{limit:1,after:first.messages.next})).json();
  assert.deepEqual(first.messages.items.map((m:any)=>m.id),['m-team1']);assert.deepEqual(rest.messages.items.map((m:any)=>m.id),['m-team2']);assert.equal(rest.messages.next,null);
  assert.equal((await f.call(f.pa.token,'inbox')).json().held.items[0].held,'h-private');
 }finally{await f.stop();}
});
test('the inbox lists an account\'s own messages, token-only; the owner sets the default idle time',async()=>{
 const f=await fixture();try{
  f.e.store.put(row('message','question',f.team.memoir,{kind:'message',information:'Should the catalog follow delivery dates? Details follow.',sender:'editor:'+f.team.memoir,recipient:f.owner.account,replyRequired:false},'editor:'+f.team.memoir,'','pending'));
  const before=sessions(f.e),ui=(await f.call(f.owner.token,'inbox')).json();
  assert.equal(ui.messages.count,1);assert.deepEqual(ui.messages.items[0],{id:'question',title:'Should the catalog follow delivery dates?',cursor:ui.messages.items[0].cursor,from:'editor:memoir'});
  assert.equal((await f.call(f.owner.token,'inbox',{ids:true})).json().messages.items[0].from,'editor:'+f.team.memoir,'a UI keeps stable IDs');
  assert.deepEqual(ui.held,{count:0,items:[]});assert.equal(sessions(f.e),before);
  assert.equal((await f.call(f.a.token,'inbox')).json().messages.count,0,'another account sees only its own inbox');
  const context=contextIdFromText((await f.call(f.owner.token,'startup')).text);
  assert.deepEqual((await f.call(f.owner.token,'inbox',{},context)).json(),ui);
  assert.equal((await f.call(f.owner.token,'monitor',{view:'open'})).json().inbox.messages.count,1);
  assert.equal((await f.call(f.a.token,'monitor',{view:'open'})).json().inbox.messages.count,0);
  const refused=(await f.call(f.a.token,'idle_time',{minutes:5})).json();
  assert.equal(refused.error,'owner_required');assert.match(refused.message,/scope:"account"/);
  assert.deepEqual((await f.call(f.owner.token,'idle_time',{minutes:10})).json(),{minutes:10,from:'memoir'});
  assert.deepEqual((await f.call(f.a.token,'idle_time',{minutes:5,scope:'account'})).json(),{minutes:5,from:'account',default:10});
  assert.equal((await f.call(f.owner.token,'idle_time',{minutes:'default'})).json().error,'idle_time');
  assert.deepEqual((await f.call(f.a.token,'idle_time',{minutes:'default',scope:'account'})).json(),{minutes:10,from:'memoir'});
  assert.equal((await f.call(f.a.token,'saving_mode',{mode:'confirm'})).isError,true);
  const changes=f.e.store.db.prepare("SELECT actor,subject,audience FROM events WHERE type='idle_time' ORDER BY seq").all();
  assert.deepEqual(changes.map(r=>[r.actor,r.subject,r.audience]),[
    [f.owner.account,f.team.memoir,'memoir'],[f.a.account,f.a.account,'private'],[f.a.account,f.a.account,'private'],
  ]);
  assert.deepEqual((await f.call(f.owner.token,'held')).json(),{count:0,items:[]});
  assert.equal((await f.call(f.owner.token,'held',{send:'h-absent'})).isError,true);
  assert.equal((await f.call(f.owner.token,'held',{send:'h-absent',discard:'h-absent'})).json().error,'held_option');
 }finally{await f.stop();}
});
