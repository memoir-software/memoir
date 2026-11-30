import {attachFixtureResources} from './helpers.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,rmSync,statSync,chmodSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createCommandApi,type CommandRequest} from '../src/command-api.ts';
import {MemoirClient,type CommandBackend} from '../src/memoir-client.ts';
import {ClientStateStore} from '../src/client-state.ts';
import {row} from '../src/store.ts';
import {contentRevision} from '../src/pages.ts';
const text=(r:any)=>r.content.map((c:any)=>c.text).join('\n');
const context=(r:any)=>{assert.equal(r.isError,undefined,text(r));assert.match(text(r),/Startup complete/);return /Context ID: (c-[a-z0-9]+)/.exec(text(r))![1];};
function fixture(){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-client-state-'))),{engine:e,unit}=createUnitEngine(join(dir,'unit'),'Fictional workshop',crypto.randomUUID());
  const host=attachFixtureResources(e,join(dir,'host.sqlite'));e.attachFeedbackState(host);e.setResource('simulation',true);
  const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(m.memoir,'Reader');
  const api=createCommandApi(e,{testMode:true}),backend:CommandBackend={contract:async()=>api.contract(),command:r=>api.command(a.token,r)};
  const path=join(dir,'private','contexts.sqlite'),clients:MemoirClient[]=[];
  const make=(b=backend,scope='fictional-bundle')=>{const c=new MemoirClient([{name:'work',backend:b}],{store:new ClientStateStore(path,scope)});clients.push(c);return c;};
  return {dir,e,m,a,backend,path,make,close:()=>{for(const c of clients)c.close();e.close();rmSync(dir,{recursive:true,force:true});}};
}

test('durable client preserves reading, exact unsent items, sources and one send across restart',async()=>{
  const f=fixture();try{
    let client=f.make();const c=context(await client.call({command:'startup'}));
    const p={id:'p_'+crypto.randomUUID().replaceAll('-',''),memoir:f.m.memoir,name:'child',title:'Child',parent:f.m.index,requires:[],links:[],body:'Fictional child.',revision:'',updated:f.e.now()};
    p.revision=contentRevision(p);f.e.store.put(row('page',p.id,f.m.memoir,p));
    const index=f.e.store.get(f.m.index)!;index.data.links.push({target:p.id,door:false});index.data.body+='\n\n[[child]] explains the fictional child.';index.data.revision=contentRevision(index.data);f.e.store.put(index);
    const prepared=await client.call({command:'read',context:c,arguments:{memoir:'work',page:'index'}});assert.equal(prepared.isError,undefined,text(prepared));assert.match(text(prepared),/explains the fictional child/);
    await client.call({command:'contribute',context:c,arguments:{memoir:'work',text:'Retained fictional knowledge.',sources:'own account'}});
    await client.call({command:'contribute',context:c,arguments:{memoir:'work',text:'Fictional report.',sources:'own account'}});
    await client.call({command:'feedback',context:c,arguments:{memoir:'work',text:'Fictional developer feedback.'}});
    await client.call({command:'source',context:c,arguments:{memoir:'work',title:'Fictional original',excerpt:'Exact café 東京 evidence.'}});
    const before=await client.call({command:'unsent',context:c,arguments:{memoir:'work'}}),sessions=f.e.store.list('session').length;
    assert.equal(f.e.store.list('unsent_items')[0].data.sources[0].content,'Exact café 東京 evidence.');
    client.close();client=f.make();
    const child=await client.call({command:'read',context:c,arguments:{memoir:'work',page:'child'}});
    assert.match(text(child),/Fictional child/);assert.doesNotMatch(text(child),/Startup complete|# system \/ purpose/);
    assert.deepEqual(await client.call({command:'unsent',context:c,arguments:{memoir:'work'}}),before);
    const sent=await client.call({command:'send',context:c,arguments:{memoir:'work'}});assert.equal(sent.isError,undefined,text(sent));
    const batches=f.e.store.list('batch').length;assert.equal(batches,1);const report=f.e.store.list('batch')[0];assert.equal(report.data.kind,'report');assert.deepEqual(report.data.items.map((i:any)=>i.text),['Retained fictional knowledge.','Fictional report.']);assert.equal(f.e.store.get(report.data.sources[0])!.data.content,'Exact café 東京 evidence.');assert.equal(f.e.feedbackStore.list('developer-feedback').length,1);
    client.close();client=f.make();await client.call({command:'send',context:c,arguments:{memoir:'work'}});
    assert.equal(f.e.store.list('batch').length,batches);assert.equal(f.e.store.list('session').length,sessions);
    assert.equal((client as any).contexts.size,0,'durable contexts are loaded only during their call');
    assert.equal(statSync(f.path).mode&0o077,0);assert.equal(statSync(join(f.dir,'private')).mode&0o077,0);
    assert.match(text(await f.make(f.backend,'another-bundle').call({command:'unsent',context:c,arguments:{memoir:'work'}})),/context_unknown/);
    const fresh=context(await client.call({command:'startup',arguments:{indexes:false}}));
    assert.notEqual(fresh,c);assert.match(text(await client.call({command:'read',context:fresh,arguments:{memoir:'work',page:'child'}})),/withheld/);
  }finally{f.close();}
});

test('an unaccepted complete output replays after restart without repeating its effect',async()=>{
  const f=fixture();try{
    let client=f.make();const c=context(await client.call({command:'startup'}));
    const packet=await client.prepare({command:'contribute',context:c,arguments:{memoir:'work',text:'Only once.',sources:'own account'}});
    client.close();client=f.make();
    const replay=await client.prepare({command:'contribute',context:c,arguments:{memoir:'work',text:'Must not be added.',sources:'own account'}});
    assert.deepEqual(replay.result.content.slice(0,-1),packet.result.content);assert.equal(replay.delivery,packet.delivery);
    client.delivered(replay.delivery);client.close();client=f.make();
    const unsent=await client.call({command:'unsent',context:c,arguments:{memoir:'work'}});
    assert.match(text(unsent),/Only once/);assert.doesNotMatch(text(unsent),/Must not be added/);
  }finally{f.close();}
});

test('lost protected response keeps exact request ID across client restart',async()=>{
  const f=fixture();let drop=false;const requests:CommandRequest[]=[];
  const backend:CommandBackend={contract:f.backend.contract,command:async r=>{requests.push(structuredClone(r));const p=await f.backend.command(r);if(drop){drop=false;throw Error('lost response');}return p;}};
  try{
    let client=f.make(backend);const c=context(await client.call({command:'startup'}));drop=true;
    assert.equal((await client.call({command:'contribute',context:c,arguments:{memoir:'work',text:'Original uncertain item.',sources:'own account'}})).isError,true);
    const original=requests.at(-1)!;client.close();client=f.make(backend);
    const recovered=await client.call({command:'contribute',context:c,arguments:{memoir:'work',text:'New item must wait.',sources:'own account'}});
    assert.equal(requests.at(-1)!.requestId,original.requestId);assert.match(text(recovered),/Recovered the earlier contribute/);
    const unsent=await client.call({command:'unsent',context:c,arguments:{memoir:'work'}});
    assert.match(text(unsent),/Original uncertain item/);assert.doesNotMatch(text(unsent),/New item must wait/);
  }finally{f.close();}
});

test('state claims refuse concurrent same-context calls but allow independent contexts',{timeout:60_000},async()=>{
  const f=fixture();let hold:Promise<void>|undefined,entered:()=>void=()=>{},release:()=>void=()=>{};
  const backend:CommandBackend={contract:f.backend.contract,command:async r=>{if(hold){entered();await hold;}return f.backend.command(r);}};
  try{
    const a=f.make(backend),c=context(await a.call({command:'startup'})),b=f.make();
    const old=await a.prepare({command:'unsent',context:c,arguments:{memoir:'work'}});a.delivered(old.delivery);
    const reached=new Promise<void>(r=>entered=r);hold=new Promise<void>(r=>release=r);
    const active=a.call({command:'unsent',context:c,arguments:{memoir:'work'}});await reached;
    a.delivered(old.delivery); // A late finish callback cannot erase this active call’s lease.
    assert.match(text(await b.call({command:'unsent',context:c,arguments:{memoir:'work'}})),/context_busy/);
    assert.match(text(await b.call({command:'startup'})),/Context ID/);
    hold=undefined;release();assert.equal((await active).isError,undefined);
    assert.doesNotMatch(text(await b.call({command:'unsent',context:c,arguments:{memoir:'work'}})),/context_busy|context_unknown/);
  }finally{release();f.close();}
});

test('invalid or unsafe state fails closed without recreating context',async()=>{
  const f=fixture();try{
    let client=f.make();const c=context(await client.call({command:'startup'}));client.close();
    const db=new DatabaseSync(f.path),saved=JSON.parse(String(db.prepare('SELECT value FROM contexts WHERE context=?').get(c)!.value));
    const missing=structuredClone(saved);delete missing.state.chains;
    db.prepare('UPDATE contexts SET value=? WHERE context=?').run(JSON.stringify(missing),c);
    client=f.make();assert.match(text(await client.call({command:'unsent',context:c,arguments:{memoir:'work'}})),/context_state_unavailable/);client.close();
    db.prepare('UPDATE contexts SET value=? WHERE context=?').run(JSON.stringify(saved),c);
    for(const owner of [{id:'broken',host:'test',pid:0,started:new Date().toISOString()},{id:'broken',host:'test',pid:123,started:'invalid'}]){
      db.prepare('UPDATE contexts SET owner=? WHERE context=?').run(JSON.stringify(owner),c);
      client=f.make();assert.match(text(await client.call({command:'unsent',context:c,arguments:{memoir:'work'}})),/context_state_unavailable/);client.close();
    }
    db.prepare('UPDATE contexts SET value=?,owner=NULL WHERE context=?').run('{"version":999}',c);db.close();
    client=f.make();assert.match(text(await client.call({command:'unsent',context:c,arguments:{memoir:'work'}})),/context_state_unavailable/);client.close();
    chmodSync(f.path,0o644);client=f.make();assert.match(text(await client.call({command:'startup'})),/context_state_unavailable/);client.close();
    chmodSync(f.path,0o600);writeFileSync(f.path,'invalid SQLite');client=f.make();assert.match(text(await client.call({command:'startup'})),/context_state_unavailable/);
  }finally{f.close();}
});
