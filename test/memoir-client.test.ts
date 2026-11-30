import {encodeJson,refsCell} from '../src/content.ts';
import {attachFixtureResources} from './helpers.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {readSequentially,worker,prepare,workshopMarkdown} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {MemoirClient,HttpCommandBackend,type CommandBackend} from '../src/memoir-client.ts';
import {pageHeadroom} from '../src/memory-bridge.ts';
import {createCommandApi,repeatableRead} from '../src/command-api.ts';
import {createClientMcp,createClientService} from '../src/client-mcp.ts';
import {digest,row} from '../src/store.ts';
import {contentRevision} from '../src/pages.ts';
/** Synthetic in-process teaching projection through native offline UPDATE guards. */
function writeFixtureTeaching(e:Engine,p:{id:string;state:string;data:any}) {
 e.store.updateCorpus(()=>{const {json,refs}=encodeJson(e.store.db,p.data);e.store.db.prepare('UPDATE records SET state=?,data=?,refs=? WHERE id=?').run(p.state,json,refsCell(refs),p.id);e.store.generation++;});
}
const text=(r:any)=>r.content.map((c:any)=>c.text).join('\n\n');
const decode=(r:any)=>JSON.parse(text(r));
const context=(r:any)=>/Context ID: (c-[a-z0-9]+)/.exec(text(r))![1];
async function fixture(name:string,options:{testMode?:boolean;owner?:boolean}={}) {
  const dir=mkdtempSync(join(tmpdir(),'memoir-v03-')),{engine:e,unit}=createUnitEngine(join(dir,'unit'),name,crypto.randomUUID());
  const host=attachFixtureResources(e,join(dir,'host.sqlite'));e.attachFeedbackState(host);e.setResource('simulation',true);
  const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(m.memoir,name,options.owner??false);
  const p=e.store.get(m.index)!;p.data.body=`Exact fictional ${name} index — café, 東京.`;p.data.revision=contentRevision(p.data);e.store.put(p);
  const server=createMemoryService(e,options);server.listen(0,'127.0.0.1');await once(server,'listening');
  const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,backend=new HttpCommandBackend(endpoint,a.token);
  return {e,m,a,server,endpoint,backend,stop:async()=>{await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});e.close();rmSync(dir,{recursive:true,force:true});}};
}

test('two independent servers share exact teaching, never credentials, contexts or ordinary credit',async()=>{
  const a=await fixture('Alpha',{owner:true}),b=await fixture('Beta',{testMode:true});
  try{
    const rights=(e:Engine)=>e.store.list('grant').map(g=>({id:g.id,memoir:g.memoir,state:g.state,target:g.data.target,available:g.data.available}));
    const grants=[rights(a.e),rights(b.e)];
    const client=new MemoirClient([{name:'alpha',backend:a.backend},{name:'beta',backend:b.backend}]);
    const started=await client.call({command:'startup'}),c=context(started),out=text(started);
    assert.equal((out.match(/^# system \/ purpose$/gm)??[]).length,1);
    assert.equal((out.match(/^# system \/ testing$/gm)??[]).length,1);
    assert.match(out,/Exact fictional Alpha index — café, 東京/);assert.match(out,/Exact fictional Beta index — café, 東京/);
    assert.match(out,/connection to alpha has owner permission/);assert.doesNotMatch(out,/connection to beta has owner permission/);
    const sa=a.e.store.list('session').filter(s=>s.data.role==='external'),sb=b.e.store.list('session').filter(s=>s.data.role==='external');
    assert.equal(sa.length,1);assert.equal(sb.length,1);assert.notEqual(sa[0].data.context,sb[0].data.context);assert.notEqual(sa[0].data.context,c);
    assert.deepEqual([rights(a.e),rights(b.e)],grants);
    assert.ok(Number(b.e.store.db.prepare('SELECT COUNT(*) n FROM events WHERE type=?').get('system_delivery_acknowledged')!.n)>0);
    assert.equal(b.e.store.db.prepare('SELECT COUNT(*) n FROM credits WHERE page=?').get(a.m.index)!.n,0);
    assert.equal(a.e.contexts.knows(b.a.token,sa[0].data.context),false);
    const read=await client.call({command:'read',context:c,arguments:{memoir:'beta',page:'index'}});
    assert.match(text(read),/Exact fictional Beta/);assert.doesNotMatch(text(read),/# system \/ purpose/);
    assert.equal(decode(await client.call({command:'wait',context:c,arguments:{batch:'b-aaaaaa'}})).error,'memoir_required');
    assert.equal((await client.call({command:'read',context:c,arguments:{memoir:'beta',page:a.m.index}})).isError,true);
    const fresh=await client.call({command:'startup'});assert.notEqual(context(fresh),c);assert.match(text(fresh),/# system \/ purpose/);
    const restarted=new MemoirClient([{name:'alpha',backend:a.backend},{name:'beta',backend:b.backend}]);
    assert.equal(decode(await restarted.call({command:'read',context:c,arguments:{memoir:'alpha',page:'index'}})).error,'context_unknown');
  }finally{await a.stop();await b.stop();}
});

test('configured startup pages and one-call selections deliver ordered, authorized preparation',async()=>{
  const a=await fixture('Alpha'),b=await fixture('Beta');
  try{
    b.e.fund(b.m.memoir,100000,crypto.randomUUID());
    const writer=worker(b.e,b.m.memoir),index=b.m.index,key=()=>crypto.randomUUID();
    prepare(b.e,writer.token,index);b.e.prepareEdit(writer.token,index);
    const child=b.e.draft(writer.token,null,workshopMarkdown('Guide','Keep the workshop door closed.'),key()).page;
    b.e.draft(writer.token,index,workshopMarkdown('Index','[[guide]] explains the workshop.'),key());
    for(const page of [index,child])b.e.prepareEdit(writer.token,page);
    const review=b.e.review(writer.token,'Add guide','Make the guide discoverable.',[],key());
    b.e.publish(writer.token,review.token,key());b.e.tasks.finish(writer.token,'success','Saved.',key());

    const alpha={memoir:'alpha',page:'index'},guide={memoir:'beta',page:'guide'};
    const client=new MemoirClient([{name:'alpha',backend:a.backend},{name:'beta',backend:b.backend,startup:false}],{startupPages:[guide]});
    const headings=(r:any)=>text(r).split('\n').filter((line:string)=>/^# (alpha|beta) \/ /.test(line));
    const ordinary=await client.call({command:'startup'});
    assert.deepEqual(headings(ordinary),['# beta / index','# beta / guide']);
    assert.match(text(ordinary),/Keep the workshop door closed/);
    assert.match(text(ordinary),/Startup complete\.$/);
    const selected=await client.call({command:'startup',arguments:{pages:[{memoir:'beta',page:'index'},alpha,{memoir:'beta',page:'[[beta:guide]]'},guide]}});
    assert.deepEqual(headings(selected),['# beta / index','# alpha / index','# beta / guide']);
    assert.equal((text(selected).match(/^# system \/ purpose$/gm)??[]).length,1);
    assert.match(text(selected),/Startup complete\.$/);
    const missing=await client.call({command:'startup',arguments:{pages:[{memoir:'beta',page:'absent'},alpha]}});
    assert.deepEqual(headings(missing),['# alpha / index']);assert.match(text(missing),/partially complete/);
    const deferred=await client.call({command:'startup',arguments:{pages:[]}});
    assert.deepEqual(headings(deferred),[]);
    assert.match(text(await client.call({command:'read',context:context(deferred),arguments:alpha})),/Exact fictional Alpha/);
    assert.deepEqual(headings(await client.call({command:'startup'})),headings(ordinary));
    const credential=b.e.store.get(digest(b.a.token))!;
    credential.state='revoked';b.e.store.put(credential);
    const revoked=await client.call({command:'startup',arguments:{pages:[guide,alpha]}});
    assert.deepEqual(headings(revoked),['# alpha / index']);assert.match(text(revoked),/partially complete/);
  }finally{await a.stop();await b.stop();}
});

test('a bounded startup selection commits no credit for a page outside the output budget',async()=>{
  const a=await fixture('Alpha');
  try{
    const api=createCommandApi(a.e),contract=api.discover(a.a.token);
    const started=await api.command(a.a.token,{contract,alias:'alpha',input:{command:'startup',arguments:{indexes:false}}});
    const input={command:'startup',context:started.context,arguments:{pages:[{memoir:'alpha',page:'index'}]}};
    const capped=await api.command(a.a.token,{contract,alias:'alpha',input,startupBudget:1,acknowledge:started.requestId});
    assert.equal(decode(capped.result).error,'startup_output_budget');
    assert.equal(a.e.store.db.prepare('SELECT COUNT(*) n FROM credits WHERE page=?').get(a.m.index)!.n,0);
    const retried=await api.command(a.a.token,{contract,alias:'alpha',input,startupBudget:200000,acknowledge:capped.requestId});
    assert.match(text(retried.result),/Exact fictional Alpha/);
  }finally{await a.stop();}
});

test('a nearly full startup keeps its delivered index, bounds later notices and can resume a second account',async()=>{
  const a=await fixture('Alpha'),b=await fixture('Beta');
  try{
    const client=new MemoirClient([{name:'alpha',backend:a.backend},{name:'beta',backend:b.backend}]);
    const alpha={memoir:'alpha',page:'index'},beta={memoir:'beta',page:'index'};
    const ordinary=await client.call({command:'startup',arguments:{pages:[alpha]}});
    const fill=(unit:typeof a,extra:number)=>{
      const index=unit.e.store.get(unit.m.index)!;
      index.data.body+='x'.repeat(extra)+' End of fictional index.';
      index.data.revision=contentRevision(index.data);unit.e.store.put(index);
    };
    fill(a,pageHeadroom-JSON.stringify(ordinary.content).length-10000);
    fill(b,15000);
    const pages=[alpha,beta,...Array.from({length:60},(_,i)=>({memoir:'alpha',page:'missing-guide-'+i}))];
    const result=await client.call({command:'startup',arguments:{pages}});
    assert.match(text(result),/End of fictional index/);
    assert.match(text(result),/startup_output_budget/);
    assert.match(text(result),/Remaining startup selections were deferred/);
    assert.match(text(result),/Startup partially complete/);
    assert.ok(JSON.stringify(result.content).length<=pageHeadroom);
    assert.equal(b.e.store.db.prepare('SELECT COUNT(*) n FROM credits WHERE page=?').get(b.m.index)!.n,0);
    const c=context(result);
    assert.match(text(await client.call({command:'startup',context:c,arguments:{indexes:false}})),/Startup complete/);
    assert.match(text(await client.call({command:'read',context:c,arguments:beta})),/Exact fictional Beta[\s\S]+End of fictional index/);
  }finally{await a.stop();await b.stop();}
});

test('deferred indexes, progressive preparation and contribution destinations remain enforced',async()=>{
  const a=await fixture('Alpha'),b=await fixture('Beta');
  try{
    const client=new MemoirClient([{name:'alpha',backend:a.backend},{name:'beta',backend:b.backend}]);
    const s=await client.call({command:'startup',arguments:{indexes:false}}),c=context(s);
    assert.doesNotMatch(text(s),/Exact fictional/);
    const denied=await client.call({command:'contribute',context:c,arguments:{memoir:'beta',text:'Fictional contribution',sources:'own account'}});
    assert.equal(decode(denied).error,'memoir_preparation');
    await client.call({command:'read',context:c,arguments:{memoir:'alpha',page:'index'}});
    assert.equal(decode(await client.call({command:'contribute',context:c,arguments:{memoir:'beta',text:'Still unread',sources:'own account'}})).error,'memoir_preparation');
    await client.call({command:'read',context:c,arguments:{memoir:'beta',page:'index'}});
    assert.equal(decode(await client.call({command:'contribute',context:c,arguments:{memoir:'beta',text:'Now prepared',sources:'own account'}})).item,1);
    const guide=await client.call({command:'read',context:c,arguments:{memoir:'system',page:'source-help'}});
    assert.match(text(guide),/# system \/ source-help/);
    const status=await client.call({command:'preparation',context:c,arguments:{memoir:'beta',page:'system:source-help'}});
    // Selected memoir must still agree with the page's namespace.
    assert.equal(status.isError,true);
    const sent=await client.call({command:'source',context:c,arguments:{memoir:'beta',title:'Fictional evidence',excerpt:'Now prepared'}});
    assert.equal(sent.isError,undefined,text(sent));
    assert.equal(b.e.store.db.prepare("SELECT COUNT(*) n FROM events WHERE type='system_delivery_acknowledged' AND json_extract(data,'$.page')='sys_source-help'").get()!.n,1);
  }finally{await a.stop();await b.stop();}
});

test('unavailable and mismatched servers remain explicit, usable peers never receive their credentials',async()=>{
  const a=await fixture('Alpha');
  try{
    const unavailable:CommandBackend={contract:async()=>{throw Error('private credential must not leak');},command:async()=>{throw Error('not reached');}};
    const mismatch:CommandBackend={contract:async()=>({api:'0.2' as any,teaching:'0'.repeat(64)}),command:async()=>{throw Error('not reached');}};
    const client=new MemoirClient([{name:'alpha',backend:a.backend},{name:'offline',backend:unavailable},{name:'different',backend:mismatch}]);
    const s=await client.call({command:'startup'}),c=context(s);
    assert.match(text(s),/partially complete/);assert.match(text(s),/contract_mismatch/);assert.doesNotMatch(text(s),/private credential/);
    assert.match(text(await client.call({command:'read',context:c,arguments:{memoir:'alpha',page:'index'}})),/Exact fictional Alpha/);
    const cred=a.e.store.get(digest(a.a.token))!;cred.state='revoked';a.e.store.put(cred);
    assert.equal((await client.call({command:'read',context:c,arguments:{memoir:'alpha',page:'index'}})).isError,true);
  }finally{await a.stop();}
});

test('host receipt validation is system-only, presentation-aware, ordered and absent from model arguments',async()=>{
  const a=await fixture('Alpha'),b=await fixture('Beta');
  try{
    const api=createCommandApi(a.e),other=createCommandApi(b.e),contract=api.contract();
    const first=await api.command(a.a.token,{contract,alias:'alpha',input:{command:'startup',arguments:{indexes:false}}});
    assert.ok(first.teaching.length>0);assert.equal(JSON.stringify(first.result).includes('presentation'),false);
    await assert.rejects(other.command(b.a.token,{contract,alias:'beta',input:{command:'startup'},received:[{page:a.m.index,revision:'0'.repeat(64),presentation:'0'.repeat(64)}]}));
    const tampered=first.teaching.map(r=>({...r,presentation:'0'.repeat(64)}));
    const second=await other.command(b.a.token,{contract,alias:'beta',input:{command:'startup',arguments:{indexes:false}},received:tampered});
    assert.match(text(second.result),/# system \/ purpose/);
    const reversed=await other.command(b.a.token,{contract,alias:'beta',input:{command:'startup',arguments:{indexes:false}},received:[...first.teaching].reverse()});
    assert.ok(reversed.teaching.length>0,'dependent receipts cannot bypass missing parents');
    const injected=await api.command(a.a.token,{contract,alias:'alpha',acknowledge:first.requestId,input:{command:'read',context:first.context,arguments:{memoir:'alpha',page:'index',received:first.teaching}}});
    assert.equal(injected.result.isError,true);
    const compatible=await other.command(b.a.token,{contract:{...contract,teaching:'f'.repeat(64)},alias:'beta',input:{command:'startup'}});assert.equal(compatible.result.isError,undefined);
    // A genuine authored variant changes the delivered presentation even when
    // the page revision and installed teaching are identical. Applicability
    // alone is now identical across the outside assistant's teaching views.
    for(const e of [a.e,b.e]){
      const p=e.store.get('sys_owner')!,system=e.store.get('system')!;
      system.data.views={...system.data.views,sys_owner:[{readers:['owner'],replace:p.data.body.split('\n')[0],with:'Fictional owner-specific presentation.'}]};
      writeFixtureTeaching(e,system);
    }
    const owner=b.e.createAccount(b.m.memoir,'Owner',true),r=a.e.contexts.open(a.a.token,'ordinary'),o=b.e.contexts.open(owner.token,'owner');
    const receipts:any[]=[];
    for(const item of a.e.preparationStatus(r.token,'sys_owner')){const p=a.e.read(r.token,item.id,{system:'system'});if(p.status==='delivered')receipts.push({page:p.id,revision:p.revision,presentation:digest(p.markdown)});}
    b.e.acknowledgeSystem(o.token,receipts);
    assert.equal(b.e.preparationStatus(o.token,'sys_owner').at(-1)!.delivered,false);
    assert.match((b.e.read(o.token,'sys_owner') as any).markdown,/Fictional owner-specific presentation/);
  }finally{await a.stop();await b.stop();}
});

test('the same coordinator works through the local RPC and authenticated hosted MCP adapter',async()=>{
  const a=await fixture('Alpha'),b=await fixture('Beta');
  const make=()=>new MemoirClient([{name:'alpha',backend:a.backend},{name:'beta',backend:b.backend}]);
  const token='fictional-adapter-token-'.repeat(3),hosted=createClientService([{client:make(),token}]);
  hosted.listen(0,'127.0.0.1');await once(hosted,'listening');
  try{
    const rpc=createClientMcp(make()),request={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'memoir',arguments:{command:'startup'}}};
    const local=(await rpc(request)).result;
    const url=`http://127.0.0.1:${(hosted.address() as any).port}/v1/mcp`;
    const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`},body:JSON.stringify(request)});
    assert.equal(response.status,200);const remote=(await response.json() as any).result;
    for(const result of [local,remote]){assert.equal((text(result).match(/^# system \/ purpose$/gm)??[]).length,1);assert.match(text(result),/Exact fictional Beta/);}
    assert.equal((await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(request)})).status,401);
  }finally{await new Promise<void>(resolve=>{hosted.close(()=>resolve());hosted.closeAllConnections();});await a.stop();await b.stop();}
});

test('uncertain mutations are not retried and a context serializes whole-result delivery',async()=>{
  const a=await fixture('Alpha');
  try{
    let calls=0;let release!:()=>void;const barrier=new Promise<void>(r=>release=r);
    const backend:CommandBackend={contract:()=>a.backend.contract(),command:async request=>{
      if(request.input.command==='contribute'&&calls++===0){await barrier;await a.backend.command(request);throw Error('lost answer');}
      return a.backend.command(request);
    }};
    const client=new MemoirClient([{name:'alpha',backend}]),c=context(await client.call({command:'startup'}));
    const pending=client.call({command:'contribute',context:c,arguments:{memoir:'alpha',text:'Retained once despite response loss',sources:'own account'}});
    const concurrent=await client.call({command:'read',context:c,arguments:{memoir:'alpha',page:'index'}});
    assert.equal(decode(concurrent).error,'context_busy');release();
    assert.equal((await pending).isError,true);assert.equal(calls,1);
    const recovered=await client.call({command:'unsent',context:c,arguments:{memoir:'alpha'}});
    assert.match(text(recovered),/Recovered the earlier contribute/);
    const unsent=decode(await client.call({command:'unsent',context:c,arguments:{memoir:'alpha'}}));
    assert.equal(unsent.items.length,1,'Recovering the lost contribution result creates no second item.');
    assert.match(JSON.stringify(unsent),/Retained once/);
  }finally{await a.stop();}
});

test('lost startup and prerequisite-bearing backend results replay before new work',async()=>{
  const a=await fixture('Alpha');
  try{
    let loseStartup=true,loseRead=true;
    const backend:CommandBackend={contract:()=>a.backend.contract(),command:async request=>{
      const packet=await a.backend.command(request);
      if(request.input.command==='startup'&&loseStartup){loseStartup=false;throw Error('lost startup');}
      if(request.input.command==='read'&&loseRead){loseRead=false;throw Error('lost prepared read');}
      return packet;
    }};
    const client=new MemoirClient([{name:'alpha',backend}]),s=await client.call({command:'startup'}),c=context(s);
    assert.match(text(s),/partially complete/);
    const recovered=await client.call({command:'startup',context:c});
    assert.match(text(recovered),/# system \/ purpose/);assert.match(text(recovered),/Recovered the earlier startup/);
    const lost=await client.call({command:'read',context:c,arguments:{memoir:'system',page:'source-help'}});
    assert.equal(lost.isError,true);
    const replayed=await client.call({command:'source',context:c,arguments:{memoir:'alpha',title:'Never added',excerpt:'Never sent'}});
    assert.match(text(replayed),/# system \/ source-help/);assert.match(text(replayed),/newly requested operation has not run/);
    assert.doesNotMatch(text(await client.call({command:'unsent',context:c,arguments:{memoir:'alpha'}})),/Never added/);
    assert.equal(a.e.store.list('session').filter(s=>s.data.role==='external').length,1,'lost startup did not make a second backend context');
  }finally{await a.stop();}
});

test('an interrupted adapter write retains exact output until the host accepts it',async()=>{
  const a=await fixture('Alpha');
  try{
    const client=new MemoirClient([{name:'alpha',backend:a.backend}]);
    const start=await client.prepare({command:'startup'}),c=context(start.result);
    const retry=await client.prepare({command:'contribute',context:c,arguments:{memoir:'alpha',text:'Must not execute',sources:'own account'}});
    assert.equal(retry.delivery,start.delivery);assert.match(text(retry.result),/# system \/ purpose/);
    assert.match(text(retry.result),/newly requested operation has not run/);
    client.delivered(retry.delivery);
    assert.doesNotMatch(text(await client.call({command:'unsent',context:c,arguments:{memoir:'alpha'}})),/Must not execute/);
  }finally{await a.stop();}
});
// Retired shared-Store workflow; native unit owners retain current protection assertions.


test('pending responses cannot be acknowledged across requests, payloads or credentials',async()=>{
  const a=await fixture('Alpha');
  try{
    const api=createCommandApi(a.e),contract=api.contract();
    const request={contract,alias:'alpha',requestId:'fictional-first',input:{command:'startup'}};
    const first=await api.command(a.a.token,request);
    assert.deepEqual(await api.command(a.a.token,request),JSON.parse(JSON.stringify(first)));
    await assert.rejects(api.command(a.a.token,{...request,input:{command:'read',arguments:{memoir:'alpha',page:'index'}}}),/request_conflict/);
    const unacknowledged=await api.command(a.a.token,{contract,alias:'alpha',requestId:'fictional-second',acknowledge:'wrong',input:{command:'contribute',context:first.context,arguments:{memoir:'alpha',text:'Not executed',sources:'own account'}}});
    assert.equal(unacknowledged.requestId,first.requestId);
    assert.equal(a.e.store.list('client-page-delivery').length,0);
    await api.command(a.a.token,{contract,alias:'alpha',requestId:'accepted-output',acknowledge:first.requestId,input:{command:'status',context:first.context,arguments:{memoir:'alpha'}}});
    assert.equal(a.e.store.list('client-page-delivery').length,0);
    assert.equal(a.e.store.list('client-pending').length,0);
    await assert.rejects(api.command(a.a.token,{contract,alias:'alpha',requestId:'nested-context',input:{command:'contribute',arguments:{context:first.context,memoir:'alpha',text:'Must not bypass acknowledgement',sources:'own account'}}}),/beside command/);
    const other=a.e.createAccount(a.m.memoir,'Other');
    const wrong=await api.command(other.token,{contract,alias:'alpha',requestId:'fictional-third',acknowledge:first.requestId,input:{command:'read',context:first.context,arguments:{memoir:'alpha',page:'index'}}});
    assert.equal(decode(wrong.result).error,'context_unknown');
    const bad=await fetch(a.endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${a.a.token}`},body:JSON.stringify({operation:'command',contract,alias:'alpha'})});
    assert.equal(bad.status,400);
  }finally{await a.stop();}
});

test('a read that recovers a protected result does not claim the read ran',async()=>{
  const a=await fixture('Alpha');
  try{
    let omitAck=true;
    const backend:CommandBackend={contract:signal=>a.backend.contract(signal),command:request=>{
      if(omitAck&&request.input.command==='read'){omitAck=false;return a.backend.command({...request,acknowledge:undefined});}
      return a.backend.command(request);
    }};
    const client=new MemoirClient([{name:'alpha',backend}]),c=context(await client.call({command:'startup'}));
    assert.deepEqual(decode(await client.call({command:'contribute',context:c,arguments:{memoir:'alpha',text:'Fictional item',sources:'own account'}})),{item:1,sources:'own account'});
    const recovered=await client.call({command:'read',context:c,arguments:{memoir:'alpha',page:'index'}});
    assert.match(text(recovered),/Recovered an earlier protected result from alpha/);
    assert.match(text(recovered),/newly requested operation has not run/);
    assert.doesNotMatch(text(recovered),/Retried the earlier read|Exact fictional Alpha/);
    assert.match(text(await client.call({command:'read',context:c,arguments:{memoir:'alpha',page:'index'}})),/Exact fictional Alpha/);
  }finally{await a.stop();}
});

test('canonical dispatch retains main argument diagnostics without echoing values',async()=>{
  const a=await fixture('Alpha');
  try{
    const api=createCommandApi(a.e),contract=api.contract();
    const reply=await api.command(a.a.token,{contract,alias:'alpha',input:{command:'startup',extra:'PRIVATE-FICTIONAL-VALUE'} as any});
    assert.equal(reply.result.isError,true);
    assert.match(text(reply.result),/Unexpected argument: extra\./);
    assert.doesNotMatch(text(reply.result),/PRIVATE-FICTIONAL-VALUE/);
    assert.equal(a.e.store.list('session').length,0);
  }finally{await a.stop();}
});

test('update notices replay without teaching credit and explicit rereads retain delivery metadata',async()=>{
  const a=await fixture('Alpha');
  try{
    const api=createCommandApi(a.e),contract=api.contract(),alias='alpha';
    const started=await api.command(a.a.token,{contract,alias,input:{command:'startup'}});
    const p=a.e.store.get('sys_external')!;p.data.body+=' Fictional revised guidance.';p.data.revision=contentRevision(p.data);writeFixtureTeaching(a.e,p);
    const reader=a.e.contexts.open(a.a.token,started.context!);
    const request={contract,alias,requestId:'notice',acknowledge:started.requestId,input:{command:'unsent',context:started.context,arguments:{memoir:alias}}};
    const noticed=await api.command(a.a.token,request);
    assert.match(text(noticed.result),/Memoir was updated/);assert.deepEqual(noticed.teaching,[]);
    assert.equal(a.e.preparationStatus(reader.token,'sys_external').at(-1)!.delivered,false,'a notice grants no new teaching credit');
    const pending=await api.command(a.a.token,{contract,alias,input:{command:'read',context:started.context,arguments:{memoir:'system',page:'external'}}});
    assert.match(text(pending.result),/Fictional revised guidance/);
    assert.equal(a.e.preparationStatus(reader.token,'sys_external').at(-1)!.delivered,true);
    assert.equal(a.e.store.list('client-pending').length,0);
    const reread=await api.command(a.a.token,{contract,alias,acknowledge:noticed.requestId,input:{command:'read',context:started.context,arguments:{memoir:'system',page:'external'}}});
    assert.match(text(reread.result),/Fictional revised guidance/);
    assert.ok(reread.teaching.some(t=>t.page==='sys_external'&&t.revision===p.data.revision));
    assert.equal(a.e.preparationStatus(reader.token,'sys_external').at(-1)!.delivered,true);
    // A compatible independently installed teaching change accepts the original
    // immutable request. Retained protected results keep their original metadata.
    const system=a.e.store.get('system')!;system.data.fingerprint='f'.repeat(64);writeFixtureTeaching(a.e,system);
    assert.equal((await api.command(a.a.token,request)).result.isError,undefined);
  }finally{await a.stop();}
});

test('retired challenge operations and reading envelopes are refused without state',async()=>{
  const a=await fixture('Alpha');try{
    const api=createCommandApi(a.e),contract=api.contract(),before=a.e.store.list('client-call').length;
    await assert.rejects(api.command(a.a.token,{contract,alias:'alpha',input:{command:'startup'},reading:{mode:'plan'}} as any),{code:'invalid_arguments'});
    for(const operation of ['reading_receipt','worker_reading_receipt','verify_reading_receipt']){
      const response=await fetch(a.endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${a.a.token}`},body:JSON.stringify({operation})});
      assert.equal(response.status,400);assert.equal((await response.json() as any).error,'invalid_request');
    }
    assert.equal(a.e.store.list('client-call').length,before);
  }finally{await a.stop();}
});
// Retired shared-Store workflow; native unit owners retain current protection assertions.



test('repeatable reads retain no source call or pending row and same-ID retry returns current content',async()=>{
  const f=await fixture('Alpha');try{
    let api=createCommandApi(f.e);const contract=api.contract(),alias='alpha';
    const startup={contract,alias,requestId:'protected-start',input:{command:'startup'}};
    const first=await api.command(f.a.token,startup);api=createCommandApi(f.e);
    assert.equal((await api.command(f.a.token,startup)).context,first.context);
    const request={contract,alias,requestId:'read-repeat',acknowledge:first.requestId,input:{command:'read',context:first.context,arguments:{memoir:alias,page:'index'}}};
    const read=await api.command(f.a.token,request);assert.match(text(read.result),/Exact fictional Alpha/);
    const p=f.e.store.get(f.m.index)!;p.data.body='LATEST AUTHORIZED CONTENT';p.data.revision=contentRevision(p.data);f.e.store.put(p);
    assert.match(text((await api.command(f.a.token,request)).result),/LATEST AUTHORIZED CONTENT/);
    assert.equal(f.e.store.list('client-call').length,1);assert.equal(f.e.store.list('client-pending').length,0);
    assert.equal(f.e.store.list('client-page-delivery').length,0);
    const write={contract,alias,requestId:'protected-memory',input:{command:'contribute',context:first.context,arguments:{memoir:alias,text:'Only one contribution',sources:'own account'}}};
    const effect=await api.command(f.a.token,write),pending=f.e.store.list('client-pending')[0];
    const blocked=await api.command(f.a.token,{...request,requestId:'unrelated-read',acknowledge:undefined});
    assert.equal(blocked.requestId,effect.requestId);assert.deepEqual(f.e.store.list('client-pending')[0],pending);
    await assert.rejects(()=>api.command(f.a.token,{...request,requestId:write.requestId}),/request_conflict/);
    api=createCommandApi(f.e);assert.deepEqual(await api.command(f.a.token,write),JSON.parse(JSON.stringify(effect)));
    assert.equal(effect.result.isError,undefined,text(effect.result));
    assert.equal(f.e.store.list('unsent_items')[0].data.items.length,1);
    await api.command(f.a.token,{...request,requestId:'accepted-effect',acknowledge:effect.requestId});
    assert.equal(f.e.store.list('client-pending').length,0);assert.equal(f.e.store.list('client-call').length,2);
    f.e.revokeCredential(f.a.account);await assert.rejects(()=>api.command(f.a.token,request));
  }finally{await f.stop();}
});

test('mutation-bearing fields, task inspection, startup and unknown commands retain protected recovery',()=>{
  for(const command of ['startup','task_inspect','contribute','memory','report','message','feedback','source','send','message_done','idle_time','editor_scribe_launch','future_command'])assert.equal(repeatableRead({command}),false,command);
  // A bundle credits every page it delivers: repeated, it would skip the parents it
  // already credited and return only the target, so it keeps its response instead.
  assert.equal(repeatableRead({command:'read_with_preparation',arguments:{memoir:'personal',page:'shipping'}}),false);
  for(const command of ['read','preparation','find','task_history','source_passage','status','wait','editor_status','unsent','held'])assert.equal(repeatableRead({command}),true,command);
  for(const [command,key] of [['unsent','remove'],['held','send'],['held','discard']])for(const value of [false,null,undefined,[]])assert.equal(repeatableRead({command,arguments:{[key]:value}}),false);
});

test('owner contributes private memory and makes native editorial work eligible through the canonical client',async()=>{
  const a=await fixture('Alpha',{owner:true}),b=await fixture('Beta');
  try{
    const client=new MemoirClient([{name:'personal',backend:a.backend},{name:'work',backend:b.backend}]);
    const c=context(await client.call({command:'startup'}));
    const call=(command:string,args:any)=>client.call({command,context:c,arguments:args});
    for(const page of ['editor-inspection','owner','owner-management'])assert.equal((await call('read',{memoir:'system',page})).isError,undefined);
    const memoir='personal-editor-memory',target=a.m.editor;
    assert.equal((await call('read',{memoir,page:'index'})).isError,undefined);
    {
      const source=await call('source',{memoir,title:'Fictional owner direction',excerpt:'Keep local advice brief.'});assert.equal(decode(source).source,1);
      assert.equal(decode(await call('contribute',{memoir,text:'The owner wants brief local advice.',sources:[1]})).item,1);
      assert.equal(decode(await call('unsent',{memoir})).items.length,1);
      assert.equal((await call('send',{memoir})).isError,undefined);
      const batch=a.e.store.list('batch',{memoir:target})[0];assert.ok(batch);
      const sid=batch.data.sources[0];
      assert.equal((await call('source_read',{memoir:'personal',source:sid})).isError,true,'a source ID cannot change the explicit memoir');
      assert.equal(decode(await call('source_read',{memoir,source:sid})).error,'unavailable');
      assert.equal(a.e.store.get(sid)!.data.content,'Keep local advice brief.');
      const retained=a.e.admitSource(target,a.a.account,'Prior private direction','Earlier private advice.');
      assert.match(text(await call('source_read',{memoir,source:retained})),/Earlier private advice/);
      assert.equal(decode(await call('source_read',{memoir:'personal',source:retained})).error,'unavailable');
      assert.equal(a.e.editor.eligibility(a.m.memoir).eligible,false,'private saving alone does not direct the editor');
    }
    const direction='Make local advice easier for new readers to find, keeping its source qualifications.';
    assert.equal(decode(await call('message',{memoir:'personal',text:direction})).item,1);
    assert.equal((await call('send',{memoir:'personal'})).isError,undefined);
    const pending=a.e.store.list('message',{memoir:a.m.memoir,state:'pending'}).filter(r=>r.data.recipient===`editor:${a.m.memoir}`);
    assert.equal(pending.length,1);assert.equal(pending[0].data.information,direction);
    assert.deepEqual(a.e.editor.candidates(a.m.memoir).map(w=>({id:w.id,kind:w.kind})),[{id:pending[0].id,kind:'message'}]);
    const help=await call('help',{memoir:'personal'});assert.equal(help.isError,undefined);
    assert.match(text(help),/contribute/);assert.match(text(help),/editor_status/);assert.doesNotMatch(text(help),/editor_scribe_launch/);
    for(const memoir of ['personal','personal-editor-memory','personal-report-guidance','personal-writing-guidance']){
      const refused=await call('editor_scribe_launch',{memoir,role:'report',assignment:'No separate writer.'});
      assert.equal(refused.isError,true,memoir);
      if(memoir==='personal')assert.equal(decode(refused).error,'unknown_command');
    }
    assert.equal(a.e.store.list('scribe-launch').length,0);
    for(const memoir of ['personal-report-guidance','personal-writing-guidance']){
      assert.equal((await call('source',{memoir,title:'Retired target',excerpt:'No new guidance intake.'})).isError,true);
      assert.equal((await call('contribute',{memoir,text:'No new guidance intake.',sources:'own account'})).isError,true);
    }
    assert.equal(b.e.store.list('batch').length,0);assert.equal(b.e.store.list('scribe-launch').length,0);assert.equal(b.e.store.list('message').length,0);
    const retired=decode(await call('send',{memoir:'personal',memory:'editor'}));assert.equal(retired.error,'invalid_arguments');assert.match(retired.message,/memory is retired/);
    const ordinary=a.e.createAccount(a.m.memoir,'Fictional reader');
    const reader=new MemoirClient([{name:'personal',backend:new HttpCommandBackend(a.endpoint,ordinary.token)}]);
    const rc=context(await reader.call({command:'startup'}));
    const denied=async(command:string,args:any)=>{const result=await reader.call({command,context:rc,arguments:args});assert.equal(result.isError,true);return text(result);};
    assert.equal(await denied('read',{memoir:'personal-editor-memory',page:'index'}),await denied('read',{memoir:'absent-memory',page:'index'}));
    const sid=a.e.store.list('batch',{memoir:target})[0].data.sources[0];
    assert.equal(await denied('source_read',{memoir:'personal',source:sid}),await denied('source_read',{memoir:'personal',source:'s_'+'f'.repeat(32)}));
    await denied('contribute',{memoir:'personal-editor-memory',text:'No ordinary access to private saving.',sources:'own account'});
    await denied('message',{memoir:'personal',text:'No ordinary authority to direct the editor.'});
    const credential=a.e.store.get(digest(a.a.token))!;credential.state='revoked';a.e.store.put(credential);
    assert.equal((await call('unsent',{memoir:'personal-editor-memory'})).isError,true);
  }finally{await a.stop();await b.stop();}
});
