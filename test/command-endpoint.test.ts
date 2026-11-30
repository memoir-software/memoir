import {attachFixtureResources} from './helpers.ts';
import test from 'node:test';
import {Check} from 'typebox/value';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {request} from 'node:http';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {digest,row} from '../src/store.ts';
import {contentRevision} from '../src/pages.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {newContextId,contextIdFromText} from '../src/context-id.ts';
import {waitLimits} from '../src/batch-wait.ts';
import {inspectDeveloperFeedback} from '../src/developer-feedback.ts';
import {commandHost} from './direct-client.ts';
import {createClientMcp} from '../src/client-mcp.ts';
import {MemoirClient} from '../src/memoir-client.ts';
import {supportRule} from '../src/refusals.ts';

const key=()=>crypto.randomUUID();
const text=(r:any)=>r.content.map((c:any)=>c.text).join('\n') as string,decode=(r:any)=>JSON.parse(r.content[0].text);
const headings=(r:any)=>[...text(r).matchAll(/^# (.+)$/gm)].map(m=>m[1]);
/** The context ID a fresh startup issued; continuing calls issue none. */
const contextOf=(r:any)=>r.issued as string|undefined;
/** The server's one surface, `/v1/commands` (#1212). */
async function start(e:Engine,port=0,options={}){
  const server=createMemoryService(e,options);server.listen(port,'127.0.0.1');await once(server,'listening');
  const base=`http://127.0.0.1:${(server.address() as any).port}`;
  return {server,base,endpoint:`${base}/v1/commands`,port:(server.address() as any).port as number,
    stop:()=>new Promise<void>((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeAllConnections();})};
}
/** One admitted native unit with independent reader credentials. */
function fixture(){
  const root=mkdtempSync(join(tmpdir(),'memoir-mcp-')),dir=join(root,'unit');
  const {engine:e,unit}=createUnitEngine(dir,'Fictional team workshop',key()),database=e.databasePath;
  const host=attachFixtureResources(e,join(root,'host.sqlite'));e.attachFeedbackState(host);e.setResource('simulation',true);
  const team={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope};
  const a=e.createAccount(team.memoir,'Alice'),b=e.createAccount(team.memoir,'Bob'),pa=e.createAccount(team.memoir,'Independent reader');
  return {dir,database,e,team,a,b,pa,hostPath:join(root,'host.sqlite')};
}
const host=commandHost;
const external=(e:Engine,context:string)=>e.store.list('session').filter(s=>s.data.role==='external'&&s.data.context===context);
function revoke(e:Engine,token:string){const credential=e.store.get(digest(token))!;credential.state='revoked';e.store.put(credential);}

test('the owner reads private editor memory by name while retired guidance and other private scopes remain unavailable (#347, #742)',async()=>{
  const f=fixture(),{e,team}=f,personal=team,owner=e.createAccount(personal.memoir,'Fictional owner',true);
  const editorIndex=e.store.get(personal.editor)!.data.index;
  const alter=(id:string,change:any)=>{
    const p=e.store.get(id)!;Object.assign(p.data,change);p.data.revision=contentRevision(p.data);e.store.put(p);
    const revision='rev_'+key();e.store.put(row('revision',revision,p.memoir,{page:p.data,reason:'fixture'},'host',id));return revision;
  };
  const child='p_'+key().replaceAll('-',''),body='Fictional private maintenance reasoning — café.';
  // Ordinary and private editor pages share names; neither redirects the other.
  const p:any={id:child,memoir:personal.editor,parent:editorIndex,title:'Private reasoning',name:'private-reasoning',body,requires:['sys_owner-management'],links:[],revision:'',updated:'2026-10-17'};
  p.revision=contentRevision(p);
  e.store.put(row('page',child,personal.editor,p));const snapshot=alter(child,{});
  alter(editorIndex,{body:`Fictional editor context.\n\n[[${child}]]`,links:[{target:child,door:false}]});
  const ordinary='p_'+key().replaceAll('-',''),local={...p,id:ordinary,memoir:personal.memoir,parent:personal.index,body:'Ordinary fictional reasoning.',requires:[],revision:''};
  local.revision=contentRevision(local);e.store.put(row('page',ordinary,personal.memoir,local));
  alter(personal.index,{body:`Ordinary context.\n\n[[${ordinary}]]`,links:[{target:ordinary,door:false}]});
  const grantRights=()=>e.store.list('grant').map(({data,...r})=>({...r,data:{target:data.target,available:data.available}}));
  const longId=/\b[mp]_[0-9a-f]{32}\b/;
  const h=await start(e),grants=grantRights();
  try{
    for(const combined of [false]){
      const token=owner.token;
      const alice=host(h.endpoint,token),memoir=combined?'personal':'memoir',aux=`${memoir}-editor-memory`,context=contextOf(await alice.call('startup'))!;
      await alice.call('read',{memoir:'system',page:'owner-management'},context);
      const status=decode(await alice.call('editor_status',{memoir},context));
      assert.deepEqual(status.editorMemory,{memoir:aux,index:`${aux}:index`});
      assert.equal('guidance' in status||'writing' in status,false);
      const index=await alice.call('read',{memoir:aux,page:'index'},context);
      assert.equal(index.isError,undefined,text(index));assert.match(text(index),/Fictional editor context/);
      assert.ok(headings(index).includes(`${aux} / index`),text(index));
      assert.ok(text(index).includes('[[private-reasoning]]'),'the child link is followable by name in its own memory');
      assert.doesNotMatch(text(index),longId);
      // The returned private-editor spelling reads unchanged; retired guidance
      // names no longer select a live audience, including on unconverted fixtures.
      assert.match(text(await alice.call('read',{memoir:aux,page:status.editorMemory.index},context)),/Fictional editor context/);
      for(const kind of ['report','writing'])assert.equal(decode(await alice.call('read',{memoir:`${memoir}-${kind}-guidance`,page:'index'},context)).error,'memoir_unavailable');
      // The ordinary memoir's index and private-reasoning stay its own.
      assert.match(text(await alice.call('read',{memoir,page:'private-reasoning'},context)),/Ordinary fictional reasoning/);
      assert.match(text(await alice.call('read',{memoir,page:'index'},context)),/Ordinary context/);
      // The editor tools take the same spellings and return them.
      const explored=decode(await alice.call('editor_explore',{memoir,page:status.editorMemory.index},context));
      assert.deepEqual([explored.target.memoir,explored.target.page],[aux,`${aux}:index`]);
      assert.deepEqual(explored.pages.map((r:any)=>r.page),[`${aux}:private-reasoning`]);assert.doesNotMatch(JSON.stringify(explored),longId);
      assert.equal(decode(await alice.call('editor_explore',{memoir,page:explored.pages[0].page},context)).target.title,'Private reasoning');
      assert.equal(decode(await alice.call('editor_explore',{memoir,page:'private-reasoning'},context)).target.memoir,memoir);
      // A new context owes its canonical ancestors; recommended system context remains optional.
      const fresh=contextOf(await alice.call('startup'))!;
      const preparation=decode(await alice.call('preparation',{memoir:aux,page:'private-reasoning'},fresh));
      assert.ok(preparation.some((r:any)=>r.memoir===aux&&r.page==='index'&&!r.delivered));
      assert.equal(preparation.some((r:any)=>r.memoir==='system'&&r.page==='owner-management'),false);
      const missing=decode(await alice.call('read',{memoir:aux,page:'private-reasoning'},fresh));assert.equal(missing.status,'withheld');
      for(const p of missing.missing)assert.equal((await alice.call('read',{memoir:p.memoir,page:p.page},fresh)).isError,undefined);
      const read=await alice.call('read',{memoir:aux,page:'private-reasoning'},fresh);assert.equal(read.isError,undefined,text(read));
      assert.match(text(read),new RegExp(body));assert.doesNotMatch(text(read),/Fictional editor context|# system \/ owner-management/);
      assert.doesNotMatch(text(read),longId);
      assert.deepEqual(decode(await alice.call('preparation',{memoir:aux,page:'private-reasoning'},fresh)).filter((r:any)=>!r.delivered),[]);
      const withheld=decode(await alice.call('history_read',{memoir:aux,page:'private-reasoning',snapshot},fresh));
      assert.equal(withheld.status,'withheld');
      for(const missing of withheld.missing){
        assert.equal(missing.memoir,missing.page==='index'?aux:'system');
        const next=missing.nextRead;
        const followed=await alice.call(next.operation,next.arguments,fresh);assert.equal(followed.isError,undefined,JSON.stringify([next,text(followed)]));
      }
      const history=await alice.call('history_read',{memoir:aux,page:'private-reasoning',snapshot},fresh);
      assert.equal(history.isError,undefined,text(history));assert.ok(text(history).includes(body));
      const historyMetadata=JSON.parse(text(history).split('\n')[0]);
      assert.equal(historyMetadata.memoir,aux);assert.equal(historyMetadata.page,'private-reasoning');
      assert.equal((await alice.call('page_history',{memoir:aux,page:'private-reasoning'},fresh)).isError,undefined);
      // A long page ID is refused with the name to use, under any memoir's name.
      const byId=decode(await alice.call('read',{memoir:aux,page:child},fresh));
      assert.equal(byId.error,'page_name_required');assert.match(byId.message,/"memoir-editor-memory:private-reasoning"|"personal-editor-memory:private-reasoning"/);
      const linked='unavailable-other';
      for(const [selected,page] of [[memoir,child],[memoir,editorIndex],[memoir,team.index],[memoir,e.store.get(team.editor)!.data.index],['system',child]]){
        assert.equal(decode(await alice.call('read',{memoir:selected,page},fresh)).error,'page_name_required');
      }
      // An unknown memoir name is refused before any page lookup.
      const unknown=await alice.call('read',{memoir:linked,page:child},fresh);
      assert.equal(decode(unknown).error,'memoir_unavailable');assert.equal(text(unknown).includes('private-reasoning'),false);
      const before=decode(await alice.call('unsent',{memoir},fresh));
      for(const [hint,error] of [[child,'page_name_required'],[`${aux}:private-reasoning`,'relevant_page']]){
        const refused=await alice.call('contribute',{memoir,text:'Must not expose private editor evidence',pages:[hint],sources:'own account'},fresh);
        assert.equal(refused.isError,true);assert.equal(decode(refused).error,error);
        assert.deepEqual(decode(await alice.call('unsent',{memoir},fresh)),before);
      }
    }
    for(const credential of [f.pa.token,e.createCredential(personal.memoir,'Collector','ordinary',[personal.memoir]).token]){
      const outsider=host(h.endpoint,credential),context=contextOf(await outsider.call('startup'))!;
      assert.equal((await outsider.call('editor_status',{memoir:'memoir'},context)).isError,true);
      assert.equal(decode(await outsider.call('read',{memoir:'memoir-editor-memory',page:'index'},context)).error,'memoir_unavailable');
      for(const command of ['read','preparation','page_history','history_read']){
        const result=await outsider.call(command,{memoir:'memoir',page:child,...(command==='history_read'?{snapshot}:{})},context);
        assert.equal(decode(result).error,'page_name_required');assert.equal(text(result).includes(body),false);assert.equal(text(result).includes('private-reasoning'),false);
      }
      assert.equal((await outsider.call('read',{memoir:'memoir',page:editorIndex},context)).isError,true);
    }
    assert.deepEqual(grantRights(),grants,'owner inspection creates no auxiliary grants or changes grant rights');
    const alice=host(h.endpoint,owner.token),context=contextOf(await alice.call('startup'))!;
    // A local name that happens to equal an auxiliary page's ID is still an ID: refused, reading neither page.
    alter(ordinary,{title:editorIndex,name:editorIndex});
    assert.equal(decode(await alice.call('read',{memoir:'memoir',page:editorIndex},context)).error,'page_name_required');
    const retired=e.store.get(child)!;retired.state='retired';e.store.put(retired);
    e.store.put(row('retirement',`retirement:${child}`,personal.editor,{publication:'pub_fixture',snapshot}));
    const refusal=decode(await alice.call('read',{memoir:'memoir-editor-memory',page:'private-reasoning'},context));
    assert.equal(refusal.error,'page_retired');assert.equal(refusal.nextRead.arguments.memoir,'memoir-editor-memory');
    assert.equal(decode(await alice.call(refusal.nextRead.operation,refusal.nextRead.arguments,context)).status,'withheld');
    const peer=e.store.get(f.pa.account)!;peer.data.owner=true;e.store.put(peer);
    assert.equal(decode(await alice.call('read',{memoir:'memoir-editor-memory',page:'index'},context)).error,'owner_configuration');
    assert.equal(e.store.get(peer.id)!.data.owner,true,'ambiguous ownership is refused without rewriting it');
  }finally{await h.stop();e.close();}
});
// Retired physical shared-Store story; current native protection owners are recorded in closure evidence.


test('startup delivers opted-in testing with complete preparation for a native credential (#353)',async()=>{
  for(const testMode of [false,true]){
    const f=fixture(),h=await start(f.e,0,{testMode});
    try{
      for(const token of [f.a.token]){
        const alice=host(h.endpoint,token,{'user-agent':'Fictional-Host/2.1  (fictional;\ttest)'});
        assert.equal((await alice.contract())&&(await (await alice.post({operation:'contract'})).json() as any).result.testMode,testMode);
        const startup=await alice.call('startup'),context=contextOf(startup)!;
        assert.equal(startup.isError,undefined);
        assert.equal(headings(startup).filter(h=>h==='system / testing').length,testMode?1:0);
        assert.equal(text(startup).includes('Development test mode is on'),testMode);
        if(testMode){
          assert.ok(text(startup).includes(f.e.store.get('sys_testing')!.data.body));
          assert.ok(headings(startup).indexOf('system / purpose')<headings(startup).indexOf('system / testing'));
          const memoir='memoir';
          const feedback=await alice.call('feedback',{memoir,text:'Fictional startup check: complete instructions helped. Merge duplicate setup instructions.'},context);
          assert.equal(feedback.isError,undefined,text(feedback));
          assert.deepEqual(decode(await alice.call('send',{memoir},context)).delivered,[decode(feedback).item]);
          // The developers learn which host sent it, from the startup request's User-Agent; the AI never sees it.
          const sent=f.e.feedbackStore.list('developer-feedback').at(-1)!;
          assert.equal(sent.data.host,'Fictional-Host/2.1 (fictional; test)');
          assert.equal(inspectDeveloperFeedback(f.hostPath).items.at(-1)!.host,'Fictional-Host/2.1 (fictional; test)');
          assert.equal(text(startup).includes('Fictional-Host'),false);
        }
        const repeat=await alice.call('startup',{},context);
        assert.deepEqual(headings(repeat),[],'current teaching is not repeated');
        assert.equal(text(repeat).includes('Development test mode is on'),testMode);
        const fresh=await alice.call('startup');
        assert.notEqual(contextOf(fresh),context);
        assert.equal(headings(fresh).filter(h=>h==='system / testing').length,testMode?1:0);
      }
    }finally{await h.stop();f.e.close();}
  }
});

test('a server answers only POST /v1/commands; its framing and refusals create no session',async()=>{
  const f=fixture(),h=await start(f.e,0,{testMode:true}),alice=host(h.endpoint,f.a.token);
  try{
    const sessions=f.e.store.list('session').length;
    // No MCP, OAuth, icon or other route on a server (#1212): AIs reach it through the Memoir MCP client.
    for(const [path,method] of [['/v1/mcp','POST'],['/v1/memory','POST'],['/icon.svg','GET'],['/favicon.ico','GET'],['/.well-known/oauth-protected-resource','GET'],['/.well-known/oauth-authorization-server','GET'],['/oauth/register','POST'],['/','GET'],['/v1/commands/','POST']] as const){
      const r=await fetch(h.base+path,{method,headers:{authorization:`Bearer ${f.a.token}`,'content-type':'application/json'},...(method==='POST'?{body:'{"jsonrpc":"2.0","id":1,"method":"initialize"}'}:{})});
      assert.equal(r.status,404,path);assert.deepEqual(await r.json(),{error:'unavailable'});
    }
    for(const method of ['GET','DELETE'])assert.equal((await fetch(h.endpoint,{method,headers:{authorization:`Bearer ${f.a.token}`}})).status,400);
    assert.equal((await alice.post({operation:'contract'},{origin:'https://example.invalid'})).status,400);
    assert.equal((await alice.post({operation:'contract'},{'content-type':'text/plain'})).status,400);
    assert.equal((await alice.post({operation:'contract'},{'content-type':'application/json; charset=utf-8'})).status,200);
    for(const token of ['','credential_fictional-unknown','memoir1.not-json','memoir1.'+Buffer.from(JSON.stringify({connections:[{name:'personal',credential:f.pa.token}],startup:['personal']})).toString('base64url')]){
      const r=await host(h.endpoint,token).post({operation:'contract'});
      assert.equal(r.status,401,token);assert.equal((await r.text()).includes(f.pa.token),false);
    }
    assert.equal((await alice.post('{"operation":')).status,400);
    for(const body of [[{operation:'contract'}],{operation:'initialize'},{operation:'tools/call'},{operation:'contract',extra:1}]){
      const r=await alice.post(body);assert.equal(r.status,400,JSON.stringify(body));assert.equal((await r.json() as any).error,'invalid_request');
    }
    const command=(input:unknown)=>alice.contract().then(contract=>alice.post({operation:'command',contract,alias:'memoir',input}));
    for(const input of [{command:'read',context:7},{command:'read',arguments:{context:'c-aaaaaa'}}])assert.equal((await command(input)).status,400,JSON.stringify(input));
    // The refusal names the unexpected fields (#762).
    const named=async(input:any)=>decode((await (await command(input)).json() as any).result.result).message;
    assert.match(await named({command:'read',extra:1}),/Nothing was done\. Unexpected argument: extra\.$/);
    assert.match(await named({command:'read',conversation:'c-x',extra:1}),/Nothing was done\. Unexpected arguments: conversation, extra\.$/);
    assert.equal(f.e.store.list('session').length,sessions);
  }finally{await h.stop();f.e.close();}
});

test('the Memoir MCP client offers one memoir tool and stateless JSON-RPC to hosts',async()=>{
  const backend={async contract():Promise<any>{throw Error('unused');},async command():Promise<any>{throw Error('unused');}};
  const mcp=createClientMcp(new MemoirClient([{name:'memoir',backend}]),true);
  const rpc=(method:string,params?:unknown,id:unknown=1)=>mcp({jsonrpc:'2.0',id,method,params});
  const initialized=await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'fictional-host',version:'1'}});
  assert.equal(initialized.result.protocolVersion,'2025-06-18');assert.deepEqual(initialized.result.capabilities,{tools:{}});assert.equal(initialized.result.serverInfo.name,'memoir');
  assert.match(initialized.result.instructions,/\{"command":"startup"\}, pass the context ID it returns on every later call/);
  assert.equal((await rpc('initialize',{protocolVersion:'1999-01-01'})).result.protocolVersion,'2025-11-25');
  assert.deepEqual((await rpc('ping')).result,{});
  assert.equal((await rpc('resources/list')).error.code,-32601);
  assert.equal(await mcp({jsonrpc:'2.0',method:'notifications/initialized'}),undefined);
  assert.equal((await mcp({id:1,method:'ping'})).error.code,-32600);
  const {tools}=(await rpc('tools/list')).result;
  assert.deepEqual(tools.map((t:any)=>t.name),['memoir']);
  assert.equal(tools[0]._meta['anthropic/maxResultSizeChars'],200000);
  assert.deepEqual(tools[0].annotations,{destructiveHint:false,openWorldHint:false});
  assert.deepEqual(Object.keys(tools[0].inputSchema.properties),['command','context','arguments']);
  assert.match(tools[0].description,/startup.*context ID.*helper or sub-agent calls startup itself/s);
  assert.equal((await rpc('tools/call',{name:'fund',arguments:{}})).error.code,-32602);
});

test('every outside command, bridge and account alike, names its missing, invalid and unexpected arguments in one refusal',async()=>{
  const f=fixture(),owner=f.e.createAccount(f.team.memoir,'Fictional owner',true),h=await start(f.e,0,{testMode:true}),olive=host(h.endpoint,owner.token);
  try{
    const context=contextOf(await olive.call('startup'));
    const refused=async(command:string,args:any)=>{
      const r=await olive.call(command,args,context),d=decode(r);assert.equal(r.isError,true,`${command} ${JSON.stringify(args)} ran`);
      assert.equal(d.error,'invalid_arguments',`${command} ${JSON.stringify(args)}`);assert.equal(d.command,command);
      assert.ok(d.arguments&&Array.isArray(d.required)&&d.teaching.page,command);
      // Every contribute below lacks a readable sources, so its refusal leads with the rule.
      assert.ok(d.message.startsWith(command==='contribute'?supportRule:'These arguments do not match '),d.message);
      return d.message as string;
    };
    const commands:string[]=decode(await olive.call('help',{},context)).commands.filter((c:string)=>c!=='help');
    // The owner's test-mode connection lists every outside command: the bridge's and the account's.
    for(const listed of ['read','contribute','editor_status','feedback','monitor','idle_time','memoirs'])assert.ok(commands.includes(listed),listed);
    const unsent=decode(await olive.call('unsent',{memoir:'memoir'},context));
    for(const retired of ['memory','report']){
      assert.equal(commands.includes(retired),false);
      const result=await olive.call(retired,{memoir:'memoir',text:'Must not enter the report.'},context);
      assert.equal(result.isError,true);assert.equal(decode(result).error,'unknown_command');
      assert.deepEqual(decode(await olive.call('unsent',{memoir:'memoir'},context)),unsent);
    }
    for(const command of commands){
      const {arguments:properties,required}=decode(await olive.call('help',{command},context));
      if(required.length)assert.ok((await refused(command,{})).includes(` Missing argument${required.length>1?'s':''}: ${required.join(', ')}.`),command);
      assert.match(await refused(command,{extra:1}),/ Unexpected argument: extra\.$/,command);
      for(const [name,schema] of Object.entries(properties)){
        const bad=[null,5,'',{}].find(value=>!Check(schema as any,value));
        assert.ok((await refused(command,{[name]:bad})).includes(` Invalid value for ${name}.`),`${command}.${name}`);
      }
    }
  }finally{await h.stop();f.e.close();}
});

test('the 4 MiB body limit accepts exact UTF-8 bytes and rejects unfinished oversized uploads without effects',async()=>{
  const f=fixture(),h=await start(f.e),alice=host(h.endpoint,f.a.token),limit=4*1024*1024;
  try{
    const command=JSON.stringify({operation:'command',contract:await alice.contract(),alias:'memoir',input:{command:'é'}});
    const exact=command+' '.repeat(limit-Buffer.byteLength(command));
    const accepted=await alice.post(exact);
    assert.equal(accepted.status,200);assert.equal(decode((await accepted.json() as any).result.result).error,'context_required');

    const startup=JSON.stringify({operation:'command',contract:await alice.contract(),alias:'memoir',input:{command:'startup',arguments:{note:'é'}}});
    const oversized=startup+' '.repeat(limit+1-Buffer.byteLength(startup));
    const sessionsBefore=f.e.store.list('session').length;
    for(const framing of ['content-length','chunked']){
      // fetch keeps uploading all 5 MiB while the server closes at 4 MiB;
      // its writer can report EPIPE before delivering the valid 413 response.
      // Send only enough to cross the limit, then read without more writes.
      // Neither framing completes: rejection must not wait to drain the body.
      const response=await new Promise<{status:number|undefined;connection:string|undefined;body:string}>((resolve,reject)=>{
        const req=request(h.endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${f.a.token}`,
          ...(framing==='content-length'?{'content-length':String(5*1024*1024)}:{'transfer-encoding':'chunked'})}},res=>{
          let body='';res.setEncoding('utf8');res.on('data',chunk=>body+=chunk);
          res.on('error',reject);
          res.on('end',()=>{resolve({status:res.statusCode,connection:res.headers.connection,body});req.destroy();});
        });
        req.on('error',reject);
        req.setTimeout(60_000,()=>req.destroy(Error('Oversized request was not rejected before upload completion.')));
        req.write(oversized);
      });
      assert.equal(response.status,413,framing);assert.equal(response.connection,'close');
      assert.deepEqual(JSON.parse(response.body),{error:'request_too_large'});
      assert.equal(f.e.store.list('session').length,sessionsBefore,'rejected startup must not create a session');
    }
    assert.equal((await alice.post({operation:'contract'})).status,200);
  }finally{await h.stop();f.e.close();}
});

test('while the administrator pauses for an update, every memoir call gets the updating notice and does nothing (#553)',async()=>{
  const f=fixture(),h=await start(f.e),pause=join(f.dir,'development-pause.json');
  try{
    const alice=host(h.endpoint,f.a.token),context=contextOf(await alice.call('startup'))!;
    const sessions=f.e.store.list('session').length,items=JSON.stringify(f.e.store.list('unsent_items'));
    writeFileSync(pause,JSON.stringify({ownerName:'Fictional Sam',updating:true}));
    // The contract still answers; a client can sign in and learn the API.
    assert.equal((await (await alice.post({operation:'contract'})).json() as any).result.api,'0.4');
    for(const [command,args,ctx] of [['startup',undefined,undefined],['read',{memoir:'memoir',page:'index'},context],['contribute',{memoir:'memoir',text:'A fictional note.',sources:'own account'},context],['status',{},undefined],['nonsense',{},'not-a-context']] as const){
      const r=await alice.call(command,args,ctx);
      assert.equal(r.isError,true);assert.equal(r.content.length,1);
      assert.deepEqual(decode(r),{error:'memoir_updating',message:'Memoir is being updated by its server owner and answers no calls until the update ends, usually within the hour. Nothing was done. Wait, then repeat this call later. If your person is waiting on Memoir, tell them it is being updated.'});
    }
    // Only the client's retained request records are written; no session, item or other effect.
    assert.equal(f.e.store.list('session').length,sessions);assert.equal(JSON.stringify(f.e.store.list('unsent_items')),items);
    // The development pause alone (no update) leaves calls working; so does no file.
    rmSync(pause);writeFileSync(pause,JSON.stringify({ownerName:'Fictional Sam'}));
    assert.equal((await alice.call('read',{memoir:'memoir',page:'index'},context)).isError,undefined);
    rmSync(pause);
    assert.equal((await alice.call('read',{memoir:'memoir',page:'index'},context)).isError,undefined);
  }finally{await h.stop();f.e.close();}
});
test('startup issues a context; the same ID finds the same session after a restart, two startups are two sessions, and missing or unknown IDs are refused',async()=>{
  const f=fixture();let e=f.e,h=await start(e);
  try{
    let alice=host(h.endpoint,f.a.token);
    const first=await alice.call('startup');
    const id=contextOf(first)!;assert.ok(id,text(first));
    assert.match(text(first),/Startup complete\.\s+Memoir: memoir\./);
    assert.deepEqual(headings(first),['system / purpose','system / reading','system / meaning','system / disclosure','system / source-integrity','system / save','system / external','memoir / index']);
    assert.equal(external(e,id).length,1);
    // A second startup is a second context with its own reading.
    const second=await alice.call('startup'),other=contextOf(second)!;
    assert.notEqual(other,id);assert.deepEqual(headings(second),headings(first));
    assert.equal(external(e,other).length,1);assert.notEqual(external(e,other)[0].id,external(e,id)[0].id);
    // A scoped helper declares deferred indexes through the same one-tool call (#465).
    const scoped=await alice.call('startup',{indexes:false});
    assert.deepEqual(headings(scoped),headings(first).slice(0,-1));assert.match(text(scoped),/Indexes deferred: /);
    // Missing or unknown contexts do nothing and direct correction of the existing ID.
    const sessions=e.store.list('session').length;
    const missing=decode(await alice.call('read',{memoir:'memoir',page:'index'}));
    assert.equal(missing.error,'context_required');assert.match(missing.message,/You left out your context ID\. Retry with the context ID your startup returned earlier/);
    assert.match(missing.message,/only if you never called startup, call it now\. Nothing was done\./);
    for(const unknown of [newContextId(),'conv-short',JSON.stringify(['native-session',null]),'main']){
      const refused=decode(await alice.call('read',{memoir:'memoir',page:'index'},unknown));
      assert.equal(refused.error,'context_unknown',unknown);assert.match(refused.message,/not a context ID Memoir issued to you; you probably mistyped or misremembered it/);
      assert.match(refused.message,/Find the exact context ID your startup returned earlier.*retry\. Only if you never called startup, call it now\. Nothing was done\./);
    }
    assert.equal(e.store.list('session').length,sessions);
    // Another account cannot use the context: its token derives another session.
    assert.equal(decode(await host(h.endpoint,f.b.token).call('status',{memoir:'memoir'},id)).error,'context_unknown');
    // Work in the first context: reading credit and an unsent item.
    assert.deepEqual(headings(await alice.call('read',{memoir:'memoir',page:'index'},id)),['memoir / index']);
    assert.deepEqual(decode(await alice.call('source',{memoir:'memoir',title:'Fictional remark',excerpt:'The keys hang by the door.'},id)),{source:1});
    const held=decode(await alice.call('contribute',{memoir:'memoir',text:'The fictional keys hang by the door.',sources:[1]},id));
    assert.equal(held.item,1,JSON.stringify(held));
    assert.equal(decode(await alice.call('help',{command:'send'})).error,'context_required');
    assert.equal(decode(await alice.call('help',{command:'send'},id)).command,'send');
    const retained=decode(await alice.call('unsent',{memoir:'memoir'},id));
    // Restart: a new process and a new engine over the same database.
    await h.stop();e.close();e=openUnitEngine(f.dir);h=await start(e,h.port);alice=host(h.endpoint,f.a.token);
    assert.deepEqual(headings(await alice.call('read',{memoir:'memoir',page:'index'},id)),['memoir / index']);
    const unsent=decode(await alice.call('unsent',{memoir:'memoir'},id));
    assert.deepEqual(unsent,retained);
    assert.deepEqual(unsent.items.map((i:any)=>[i.kind,i.text]),[['report','The fictional keys hang by the door.']]);
    assert.deepEqual(unsent.sources,[{source:1,title:'Fictional remark',characters:'The keys hang by the door.'.length}]);
    // Startup with the context continues it rather than issuing another.
    const again=await alice.call('startup',undefined,id);
    assert.equal(contextOf(again),undefined);assert.deepEqual(headings(again),[],'current preparation is not repeated');
    // The unsent items belongs to its context.
    assert.deepEqual(decode(await alice.call('unsent',{memoir:'memoir'},other)).items,[]);
    assert.equal(external(e,id).length,1);
  }finally{await h.stop();e.close();}
});

test('a send is listed after restart, and a fresh context gets fresh preparation',async()=>{
  const f=fixture();let e=f.e,h=await start(e);
  try{
    let alice=host(h.endpoint,f.a.token);
    const startup=await alice.call('startup'),id=contextOf(startup)!;
    const information='The fictional workshop accepts deliveries before 17:00.';
    // A typo cannot add to the unsent items; following the refusal reuses the original context.
    assert.equal(decode(await alice.call('source',{memoir:'memoir',title:'Fictional workshop notice',excerpt:information},id+'x')).error,'context_unknown');
    assert.equal(e.store.list('unsent_items').length,0);
    assert.deepEqual(decode(await alice.call('source',{memoir:'memoir',title:'Fictional workshop notice',excerpt:information},id)),{source:1});
    assert.deepEqual(decode(await alice.call('contribute',{memoir:'memoir',text:information,sources:[1]},id)),{item:1,sources:[1]});
    const sent=decode(await alice.call('send',{memoir:'memoir'},id)),batch=sent.batches[0].batch;
    const saved=e.store.get(batch)!;
    assert.deepEqual(saved.data.items.map((item:any)=>[item.kind,item.text]),[['report',information]]);
    // The supplied original and the contribution's own testimony both survive.
    assert.equal(saved.data.sources.length,2);
    assert.deepEqual(saved.data.sources.map((source:string)=>e.store.get(source)!.data.content),[information,information]);
    assert.equal(e.store.get(saved.data.sources[0])!.data.description,'Fictional workshop notice');
    const listed=decode(await alice.call('sent',{memoir:'memoir'},id));
    assert.deepEqual(listed.batches.map((p:any)=>[p.batch,p.progress]),[[batch,'queued']]);
    await h.stop();e.close();e=openUnitEngine(f.dir);h=await start(e,h.port);alice=host(h.endpoint,f.a.token);
    assert.deepEqual(decode(await alice.call('sent',{memoir:'memoir'},id)),listed);
    // A new context receives all preparation; it can see the accepted batch without resending it.
    const fresh=await alice.call('startup'),freshId=contextOf(fresh)!;
    assert.notEqual(freshId,id);assert.deepEqual(headings(fresh),headings(startup));
    assert.deepEqual(decode(await alice.call('sent',{memoir:'memoir'},freshId)).batches.map((p:any)=>p.batch),[batch]);
    assert.deepEqual(e.store.get(batch),saved);
    assert.equal(e.store.list('batch',{memoir:f.team.memoir,state:'pending'}).length,1);
    await alice.call('read',{memoir:'system',page:'recovery-help'},freshId);
    const recovery=text(await alice.call('read',{memoir:'system',page:'recovery'},freshId));
    assert.match(recovery,/Call `\{"command":"startup"\}` without your context ID for a new ID and fresh preparation; never reuse the old ID/);
  }finally{await h.stop();e.close();}
});
// Retired physical shared-Store story; current native protection owners are recorded in closure evidence.


test('a revoked credential is refused, also for a context it already started',async()=>{
  const f=fixture(),h=await start(f.e),alice=host(h.endpoint,f.a.token);
  try{
    const id=contextOf(await alice.call('startup'))!;
    revoke(f.e,f.a.token);
    const contract=await alice.contract();
    for(const body of [{operation:'contract'},{operation:'command',contract,alias:'memoir',input:{command:'status',context:id,arguments:{memoir:'memoir'}}}])
      assert.equal((await alice.post(body)).status,401);
  }finally{await h.stop();f.e.close();}
});

test('a held wait delays no call in another context, and two concurrent startups are two contexts',async()=>{
  // One context runs one call at a time: the Memoir MCP client serializes it.
  const f=fixture(),h=await start(f.e),alice=host(h.endpoint,f.a.token);
  const bounds={...waitLimits};
  try{
    waitLimits.boundMs=1_000;
    const id=contextOf(await alice.call('startup'))!,other=contextOf(await alice.call('startup'))!;
    assert.deepEqual(decode(await alice.call('source',{memoir:'memoir',title:'Fictional remark',excerpt:'The workshop opens at eight.'},id)),{source:1});
    assert.deepEqual(decode(await alice.call('contribute',{memoir:'memoir',text:'The fictional workshop opens at eight.',sources:[1]},id)),{item:1,sources:[1]});
    const sent=decode(await alice.call('send',{memoir:'memoir'},id));assert.ok(sent.batches,JSON.stringify(sent));
    const done:Record<string,number>={},started=Date.now();
    const timed=(name:string,p:Promise<any>)=>p.then(r=>{done[name]=Date.now();return r;});
    const waiting=timed('wait',alice.call('wait',{memoir:'memoir',batch:sent.batches[0].batch},id));
    const first=await timed('first',alice.call('contribute',{memoir:'memoir',text:'The ladder is in the shed.',sources:'own account'},other));
    const read=await timed('read',alice.call('read',{memoir:'system',page:'commands'},other));
    const status=await timed('status',alice.call('status',{memoir:'memoir'},other));
    const wait=await waiting;
    assert.match(decode(wait).next,/Call wait again/);assert.ok(done.wait-started<10_000,`held ${done.wait-started} ms`);
    for(const name of ['first','read','status'])assert.ok(done[name]<done.wait,`${name} waited behind wait`);
    for(const r of [first,status])assert.equal(r.isError,undefined,text(r));
    assert.deepEqual(headings(read),['system / commands']);
    assert.equal(decode(await alice.call('unsent',{memoir:'memoir'},other)).items.filter((i:any)=>i.text==='The ladder is in the shed.').length,1);
    // Two startups at once are two contexts.
    const ids=(await Promise.all([alice.call('startup'),alice.call('startup')])).map(contextOf);
    assert.equal(new Set(ids).size,2);for(const one of ids)assert.equal(external(f.e,one!).length,1);
  }finally{Object.assign(waitLimits,bounds);await h.stop();f.e.close();}
});

test('short IDs retry retained collisions, including ended sessions and accounts outside the startup selection',async()=>{
  const f=fixture();let e=f.e;
  try{
    const old='c-aaaaaa',fresh='c-bbbbbb';
    e.contexts.open(f.a.token,old);e.contexts.open(f.pa.token,old);
    const retained=external(e,old);
    assert.equal(retained.length,2);
    assert.equal(e.store.db.prepare('SELECT COUNT(*) AS n FROM credits').get()!.n,0);
    for(const s of retained){s.state='ended';e.store.put(s);}
    assert.equal(e.contexts.knows(f.a.token,old),false);
    e.close();e=openUnitEngine(f.dir);
    let attempts=0;
    assert.equal(e.contexts.newId([f.pa.token],()=>++attempts===1?old:fresh),fresh);
    assert.equal(attempts,2,'restart and session retirement cannot release an issued label');
    assert.equal(external(e,old).length,2);
    const before=e.store.list('session').length;
    assert.throws(()=>e.contexts.newId([f.pa.token],()=>old),/Could not allocate/);
    assert.equal(e.store.list('session').length,before,'exhausted retries claim no context');
    // Reservations are global, including an account not yet opened by a multi token.
    assert.throws(()=>e.contexts.newId([f.b.token],()=>fresh),/Could not allocate/);
    revoke(e,f.a.token);
    let mixedAttempts=0;
    assert.equal(e.contexts.newId([f.a.token,f.pa.token],()=>++mixedAttempts===1?old:'c-cccccc'),'c-cccccc');
    assert.equal(mixedAttempts,2,'revoked connections still participate in collision checks');
    assert.equal(external(e,'c-cccccc').length,0,'reservation opens no account session');
  }finally{e.close();}
});

test('startups through separate command endpoints claim separate IDs, and cache eviction releases none',async(t)=>{
  const f=fixture(),h=await start(f.e),second=await start(f.e);
  const allocate=f.e.contexts.newId.bind(f.e.contexts),candidates=['c-aaaaaa','c-aaaaaa','c-bbbbbb'];
  t.mock.method(f.e.contexts,'newId',(credentials:string[])=>allocate(credentials,()=>candidates.shift()!));
  try{
    const alice=host(h.endpoint,f.a.token),other=host(second.endpoint,f.pa.token);
    const firstResult=await alice.call('startup'),secondStartup=await other.call('startup');
    const a=contextOf(firstResult)!,b=contextOf(secondStartup)!;
    assert.equal(a,'c-aaaaaa');assert.equal(b,'c-bbbbbb');assert.equal(candidates.length,0);
    assert.equal((await other.call('contribute',{memoir:'memoir',text:'Other context only',sources:'own account'},b)).isError,undefined);
    assert.doesNotMatch(text(await alice.call('unsent',{memoir:'memoir'},a)),/Other context only/);
    assert.deepEqual(headings(firstResult),['system / purpose','system / reading','system / meaning','system / disclosure','system / source-integrity','system / save','system / external','memoir / index']);
    // Evict the original endpoint entry without creating new contexts.
    for(let n=0;n<64;n++)await host(h.endpoint,f.e.createAccount(f.team.memoir,`Fixture ${n}`).token).call('help');
    candidates.push(a,b,'c-cccccc');
    assert.equal(contextOf(await alice.call('startup')),'c-cccccc');
    assert.equal(candidates.length,0,'cache eviction cannot release either reservation');
  }finally{await h.stop();await second.stop();f.e.close();}
});

test('a refused startup retains its reserved label without opening a reading session',async(t)=>{
  const f=fixture(),h=await start(f.e),alice=host(h.endpoint,f.a.token);
  const allocate=f.e.contexts.newId.bind(f.e.contexts),candidates=['c-aaaaaa','c-aaaaaa','c-bbbbbb'];
  t.mock.method(f.e.contexts,'newId',(credentials:string[])=>allocate(credentials,()=>candidates.shift()!));
  try{
    assert.equal((await alice.call('startup',{unexpected:true})).isError,true);
    assert.equal(external(f.e,'c-aaaaaa').length,0);
    assert.equal(contextOf(await alice.call('startup')),'c-bbbbbb');
    assert.equal(candidates.length,0);
  }finally{await h.stop();f.e.close();}
});

