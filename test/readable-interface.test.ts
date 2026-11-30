import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine} from '../src/unit.ts';
import {loadSystem} from '../src/system.ts';
import {ConnectionBridge} from '../src/connection-bridge.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {contentRevision} from '../src/pages.ts';
import {renderPage,proseLength} from '../src/pages.ts';
import {row} from '../src/store.ts';

const key=()=>crypto.randomUUID(), text=(r:any)=>r.content.filter((part:any)=>part.type==='text').map((part:any)=>part.text).join('\n\n') as string;
const json=(r:any)=>JSON.parse(text(r));
function fixture(){
  const directory=join(mkdtempSync(join(tmpdir(),'memoir-readable-')),'unit'),{engine:e,unit}=createUnitEngine(directory,'Private workshop',key());
  const personal={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(unit.memoir,'Reader');
  const config={name:'personal',credential:a.token};
  const bridge=new ConnectionBridge(e,config);
  const call=(name:string,args:any={},context='main')=>bridge.callAsync(name,args,context,key());
  const alter=(id:string,change:any)=>{const p=e.store.get(id)!;Object.assign(p.data,change);p.data.revision=contentRevision(p.data);e.store.put(p);e.store.put(row('revision','rev_'+key(),p.memoir,{page:p.data,reason:'fixture'},'host',id));};
  // Retained raw records deliberately keep historical title-derived spellings.
  // Current authored names are covered through publication in native-page-names.test.ts.
  const child=(memoir:string,parent:string,title:string,body:string)=>{assert.equal(memoir,personal.memoir);const id='p_'+key().replaceAll('-',''),p:any={id,memoir,parent,title,name:title.toLowerCase().replaceAll(' ','-'),body,requires:[],links:[],revision:'',updated:'2026-10-11'};p.revision=contentRevision(p);e.store.put(row('page',id,memoir,p));return id;};
  return {e,personal,bridge,call,alter,child,config};
}

test('startup delivers a large page complete, and an unusable credential fails explicitly',async()=>{
  const f=fixture();try{
    const large='Complete fictional prose — café.\n'.repeat(7000);f.alter(f.personal.index,{body:large});
    const result=await f.call('startup');
    assert.match(text(result),/^Startup complete/);assert.ok(text(result).includes(large));
    const failed=await new ConnectionBridge(f.e,{name:'missing',credential:'invalid'}).callAsync('startup',{},'main',key());
    assert.match(text(failed),/^Startup partially complete/);assert.match(text(failed),/Could not open missing/);
  }finally{f.e.close();}
});

test('readable startup removes serialized wire overhead on the same delivered fixture',async t=>{
  const f=fixture();try{
    const result=await f.call('startup',{}),pages=['sys_purpose','sys_reading','sys_meaning','sys_disclosure','sys_source-integrity','sys_save','sys_external',f.personal.index].map(id=>f.e.store.get(id)!.data);
    const legacyMeta={status:'prepared',selected:['personal'],pages:pages.map(p=>({id:p.id,memoir:p.memoir,revision:p.revision}))};
    const legacy=JSON.stringify(legacyMeta)+pages.map(p=>`\n\n${JSON.stringify({page:p.id,memoir:p.memoir,revision:p.revision})}\n\n${renderPage(p)}`).join('');
    const before=Buffer.byteLength(legacy),after=Buffer.byteLength(text(result));
    assert.equal((text(result).match(/^Startup read:/gm)??[]).length,pages.length,'the comparison includes every complete startup page');
    assert.ok(after<before);t.diagnostic(`same fixture serialized bytes: before ${before}, after ${after}, removed ${before-after}`);
  }finally{f.e.close();}
});

function retireFixture(f:ReturnType<typeof fixture>,page:string){
  // Retain genuine history ordering, including the final pre-retirement copy.
  f.alter(page,{});
  const snapshot=f.e.store.db.prepare('SELECT revision FROM history_order WHERE page=? ORDER BY seq DESC LIMIT 1').get(page)!.revision as string;
  const p=f.e.store.get(page)!;p.state='retired';f.e.store.put(p);
  f.e.store.put(row('retirement',`retirement:${page}`,p.memoir,{publication:'pub_fixture_retire',snapshot}));
  f.e.store.put(row('revision','rev_'+key(),p.memoir,{page:p.data,reason:'pub_fixture_retire',retired:true},'',page));
  return snapshot;
}

test('native bridge retained raw name reuse selects active identity and snapshots keep retired identity readable',()=>{
  const f=fixture();try{
    const bridge=new MemoryBridge(f.e,f.config.credential);
    const call=(name:string,args:any)=>bridge.call(name,args,'single',key());
    assert.equal(call('startup',{}).isError,undefined);
    assert.equal(call('read',{memoir:'memoir',page:'index'}).isError,undefined);
    const old=f.child(f.personal.memoir,f.personal.index,'Reuse: archive/current','Original retained wording.');const snapshot=retireFixture(f,old);
    const fresh=f.child(f.personal.memoir,f.personal.index,'Reuse: archive/current','Fresh current wording.');f.alter(fresh,{});
    const freshSnapshot=f.e.store.db.prepare('SELECT revision FROM history_order WHERE page=? ORDER BY seq DESC LIMIT 1').get(fresh)!.revision as string;
    f.alter(f.personal.index,{body:`Current planning.\n\n[[${fresh}]] explains the current account.`,links:[{target:fresh,door:false}]});
    assert.equal(call('read',{memoir:'memoir',page:'index'}).isError,undefined);
    assert.match(text(call('read',{memoir:'memoir',page:'reuse:-archive/current'})),/Fresh current wording/);
    assert.equal(call('history_read',{memoir:'memoir',page:'index',snapshot}).isError,undefined);
    const history=call('history_read',{memoir:'memoir',page:'reuse:-archive/current',snapshot});assert.equal(history.isError,undefined);assert.match(text(history),/Original retained wording/);assert.equal(text(history).includes('Fresh current wording'),false);
    const listed=json(call('page_history',{memoir:'memoir',page:'reuse:-archive/current',snapshot}));assert.equal(listed.retirement.snapshot,snapshot);assert.ok(fresh);
    assert.equal(call('history_read',{memoir:'memoir',page:'index',snapshot:freshSnapshot}).isError,undefined);
    const replacementHistory=call('history_read',{memoir:'memoir',page:'reuse:-archive/current',snapshot:freshSnapshot});assert.equal(replacementHistory.isError,undefined);
    assert.match(text(replacementHistory),/Fresh current wording/);assert.equal(text(replacementHistory).includes('Original retained wording'),false);
    assert.equal(json(call('page_history',{memoir:'memoir',page:'reuse:-archive/current',snapshot:freshSnapshot})).retirement,null);
    assert.equal(call('history_read',{memoir:'work',page:'reuse:-archive/current',snapshot:freshSnapshot}).isError,true);
  }finally{f.e.close();}
});

for(const multi of [false,true])test(`${multi?'connection':'memory'} bridge retained raw-name retirement is readable and every preparation route is followable`,async()=>{
  const f=fixture();try{
    const token=f.config.credential,bridge=multi?new ConnectionBridge(f.e,f.config):new MemoryBridge(f.e,token);
    const call=async(name:string,args:any)=>bridge.callAsync(name,args,'retired',key());
    await call('startup',{});
    const page=f.child(f.personal.memoir,f.personal.index,'Archive: intake/review','Historical child content.');const snapshot=retireFixture(f,page);
    const memoir=multi?'personal':'memoir',error=json(await call('read',{memoir,page:'archive:-intake/review'}));assert.equal(error.error,'page_retired');
    const recovery=error;assert.deepEqual(recovery.nextRead.arguments,{memoir,page:'archive:-intake/review',snapshot});assert.equal(recovery.page,'archive:-intake/review');assert.equal(JSON.stringify(error).includes(page),false);
    let historical=await call(recovery.nextRead.operation,recovery.nextRead.arguments);assert.equal(historical.isError,undefined);
    const withheld=JSON.parse(text(historical));assert.equal(withheld.status,'withheld');
    for(const missing of withheld.missing){assert.equal(missing.nextRead.arguments.memoir,memoir);assert.equal((await call(missing.nextRead.operation,missing.nextRead.arguments)).isError,undefined);}
    historical=await call(recovery.nextRead.operation,recovery.nextRead.arguments);assert.match(text(historical),new RegExp(`# ${memoir} / archive:-intake/review`));assert.match(text(historical),/Historical child content/);
    assert.equal((await call('history_read',{memoir:'system',page:'archive:-intake/review',snapshot})).isError,true);
  }finally{f.e.close();}
});

for(const multi of [false,true])test(`${multi?'connection':'memory'} bridge uses retained raw punctuation names for preparation, reading and references`,async()=>{
  const f=fixture();try{
    const token=f.config.credential,bridge=multi?f.bridge:new MemoryBridge(f.e,token);
    const call=(name:string,args:any)=>bridge.callAsync(name,args,'punctuation',key());
    const memoir=multi?'personal':'memoir';
    if(multi)assert.equal((await call('startup',{})).isError,undefined);
    else assert.equal((await call('startup',{})).isError,undefined);
    const title='Bootstrap: intake/review',pageName='bootstrap:-intake/review';
    const page=f.child(f.personal.memoir,f.personal.index,title,'Fictional intake guidance.'),foreign='p_'+'f'.repeat(32);
    f.alter(f.personal.index,{body:`Personal context.\n\n[[${page}]] explains intake.`,links:[{target:page,door:false}]});
    if(!multi){const missing=json(await call('read',{memoir,page:pageName}));assert.equal(missing.status,'withheld');assert.deepEqual(missing.missing,[{memoir,page:'index',proseCharacters:proseLength(f.e.store.get(f.personal.index)!.data.body),because:{relation:'parent',of:pageName},changed:true}]);}
    assert.equal(json(await call('preparation',{memoir,page:pageName})).at(-1).page,pageName);
    assert.equal((await call('read',{memoir,page:'index'})).isError,undefined);
    const source=f.e.admitSource(f.personal.memoir,'fixture','Fictional source','Keep complete intake notes.');
    f.alter(page,{body:`Fictional intake guidance.[^note]\n\n[^note]: ${source}`});
    const found=json(await call('find',{memoir,query:'intake'}));assert.ok(found.matches.some((p:any)=>p.page===pageName));
    assert.match(text(await call('read',{memoir,page:pageName})),/Fictional intake guidance/);
    assert.equal(json(await call('source_reference',{memoir,page:pageName,reference:'note'})).source.content,'Keep complete intake notes.');
    assert.deepEqual(json(await call('contribute',{memoir,text:'Keep intake guidance.',pages:[pageName],sources:'own account'})),{item:1,sources:'own account'});
    const sent=await call('send',{memoir});assert.equal(sent.isError,undefined,text(sent));
    const batch=f.e.store.get(json(sent).batches[0].batch)!;assert.equal(batch.data.items[0].pages[0].page,page);assert.equal(batch.data.items[0].pages[0].name,pageName);
    assert.deepEqual(batch.data.items.map((item:any)=>[item.kind,item.text]),[['report','Keep intake guidance.']]);
    assert.equal((await call('read',{memoir:'work',page:'index'})).isError,true);
    for(const invalid of [foreign,` ${pageName}`])assert.equal((await call('read',{memoir,page:invalid})).isError,true);
    // A copied link, or the name with this memoir's displayed prefix, resolves
    // here; another memoir's prefix says which memoir to name instead (#532).
    for(const copied of [`[[${pageName}]]`,`${memoir}:${pageName}`,`[[${memoir}:${pageName}]]`])assert.match(text(await call('read',{memoir,page:copied})),/Fictional intake guidance/);
    assert.equal(json(await call('preparation',{memoir,page:`[[${memoir}:${pageName}]]`})).at(-1).page,pageName);
    const other=json(await call('read',{memoir,page:`[[work:${pageName}]]`}));assert.deepEqual([other.error,other.memoir,other.page],['unavailable',undefined,undefined]);
    // A system link copied with its prefix says to name memoir system (#532).
    const system=json(await call('read',{memoir,page:'[[system:index]]'}));assert.deepEqual([system.error,system.memoir,system.page],['page_other_memoir','system','index']);
    const session=f.e.contexts.open(token,key());assert.throws(()=>f.e.contexts.hostScopedPage(session.token,'m_'+'f'.repeat(32),pageName),{code:'unavailable'});
    assert.match(text(await call('read',{memoir,page:pageName})),/Fictional intake guidance/);
  }finally{f.e.close();}
});


test('native readable page, citation and contribution preserve exact evidence and detect stale references',async()=>{
 const f=fixture();try{
  const page=f.child(f.personal.memoir,f.personal.index,'Shipping','Deliveries arrive Friday.');
  f.alter(f.personal.index,{body:`Planning context.\n\n[[${page}]] explains shipping.`,links:[{target:page,door:false}]});
  const started=await f.call('startup',{});assert.equal(started.isError,undefined);assert.match(text(started),/# personal \/ index/);assert.doesNotMatch(text(started),new RegExp(page));
  const source=f.e.admitSource(f.personal.memoir,'fixture','Fictional notice','Delivery is Friday.');f.alter(page,{body:`Deliveries arrive Friday.[^notice]\n\n[^notice]: ${source} Fictional notice.`});
  const read=await f.call('read',{memoir:'personal',page:'shipping'});assert.equal(text(read),'# personal / shipping\n\nDeliveries arrive Friday.[^notice]\n');
  const cited=json(await f.call('source_reference',{memoir:'personal',page:'shipping',reference:'notice'}));assert.equal(cited.source.content,'Delivery is Friday.');assert.equal('revision' in cited,false);
  assert.deepEqual(json(await f.call('source',{memoir:'personal',title:'Fictional notice',excerpt:'Delivery is Friday.'})),{source:1});
  assert.deepEqual(json(await f.call('contribute',{memoir:'personal',text:'Retain the notice.',pages:['shipping'],sources:[1]})),{item:1,sources:[1]});
  const sent=await f.call('send',{memoir:'personal'});assert.equal(sent.isError,undefined,text(sent));
  const batch=f.e.store.get(json(sent).batches[0].batch)!;assert.equal(batch.memoir,f.personal.memoir);assert.equal(batch.data.items[0].pages[0].page,page);
  assert.deepEqual(batch.data.items.map((item:any)=>[item.kind,item.text]),[['report','Retain the notice.']]);
  assert.deepEqual(batch.data.sources.map((id:string)=>f.e.store.get(id)!.data.content),['Delivery is Friday.','Retain the notice.']);
  const before=json(await f.call('unsent',{memoir:'personal'}));
  const refused=await f.call('contribute',{memoir:'unavailable-peer',text:'Wrong destination.',pages:['shipping'],sources:'own account'});
  assert.equal(refused.isError,true);assert.equal(json(refused).error,'memoir_unavailable');
  assert.deepEqual(json(await f.call('unsent',{memoir:'personal'})),before);
  f.alter(page,{body:`Changed delivery.[^notice]\n\n[^notice]: ${source} Fictional notice.`});assert.equal(json(await f.call('source_reference',{memoir:'personal',page:'shipping',reference:'notice'})).error,'stale_reference');
 }finally{f.e.close();}
});
