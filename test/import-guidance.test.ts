import {setupUnit} from './native-helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';

test('unsent-item help is discoverable from ordinary routes and delivers its real preparation',()=>{
 const {e,m}=setupUnit(undefined,{systemPages:loadSystem(),title:'Fictional workshop'});try{
  const a=e.createAccount(m.memoir,'Contributor');
  const b=new MemoryBridge(e,a.token,false,Infinity,'workshop');
  const read=(page:string):string=>{
   let result=b.call('read',{memoir:'system',page},'main',crypto.randomUUID());
   if(!result.content[0].text.startsWith('# ')){const detail=JSON.parse(result.content[0].text);if(detail.status==='withheld'){for(const p of detail.missing)read(p.page);result=b.call('read',{memoir:'system',page},'main',crypto.randomUUID());}}
   assert.equal(result.isError,undefined,JSON.stringify(result));
   return result.content[0].text;
  };
  assert.match(read('index'),/\[\[system:unsent\]\]/,'the catalog offers the unsent items');
  assert.match(read('import'),/\[\[system:what-memory-is-for\]\]/,'import offers setup guidance by usable page name');
  const delivered=read('unsent');
  assert.match(delivered,/`wait\(\{batch\}\)`/);
  assert.match(delivered,/send it only after reading the earlier batch's reply/,'dependent items wait for the earlier reply');
  // Verify graph preparation independently for a fresh reader; the optional help is not mandatory startup.
  const fresh=e.contexts.open(a.token,'fresh');
  assert.deepEqual(e.preparationStatus(fresh.token,'sys_import').map(p=>p.id),
   ['sys_purpose','sys_disclosure','sys_source-integrity','sys_save','sys_unsent','sys_import']);
  assert.ok(!e.preparationStatus(fresh.token,'sys_external').some(p=>['sys_unsent','sys_import'].includes(p.id)));
 }finally{e.close();}
});

test('delivered import examples add their supporting evidence, reuse its source and send ordinary batches',()=>{
 const {e,m,owner:a}=setupUnit(undefined,{systemPages:loadSystem(),title:'Fictional personal memoir'});try{
  const b=new MemoryBridge(e,a.token,false,Infinity,'personal');
  function call(name:string,args:any,context='main'):any{
   let result=b.call(name,args,context,crypto.randomUUID());
   if(name==='read'&&!result.content[0].text.startsWith('# ')){const detail=JSON.parse(result.content[0].text);if(detail.status==='withheld'){for(const p of detail.missing)call('read',{memoir:p.memoir,page:p.page},context);result=b.call(name,args,context,crypto.randomUUID());}}
   assert.equal(result.isError,undefined,JSON.stringify(result));
   const text=result.content[0].text;
   return text.startsWith('# ')?{status:'delivered',text}:JSON.parse(text.split('\n')[0]);
  }
  for(const page of ['index','external','source-help','import']){
   const result=call('read',{memoir:'system',page});
   assert.notEqual(result.status,'withheld');
  }
  call('read',{memoir:'personal',page:'index'});
  const text=readFileSync(new URL('../instructions/import.md',import.meta.url),'utf8');
  // Execute the actual help example through the public schema.
  const examples=[...text.matchAll(/```javascript\n([\s\S]*?)\n```/g)].map(m=>m[1]);
  assert.equal(examples.length,1);
  const results:any[]=[];
  Function('source','contribute','send',examples[0])(
   (args:any)=>results.push(call('source',args)),(args:any)=>results.push(call('contribute',args)),(args:any)=>results.push(call('send',args)));
  const [added,item,sent]=results;
  assert.deepEqual(added,{source:1});assert.deepEqual(item,{item:1,sources:[1]});
  assert.equal(sent.batches.length,1);assert.equal(sent.batches[0].kind,'report');
  const first=e.store.get(sent.batches[0].batch)!,source=first.data.sources[0];
  const denied=b.call('source_read',{memoir:'personal',source},'main',crypto.randomUUID());
  assert.equal(JSON.parse(denied.content[0].text).error,'unavailable');
  const retained=e.store.get(source)!;assert.equal(retained.parent,first.id);
  assert.equal(retained.data.content,'Use plain language in all correspondence. Grant letters should also explain the requested research clearly.');
  // Another context's unsent item never joins this context's batch.
  for(const page of ['index','external'])call('read',{memoir:'system',page},'earlier');
  call('read',{memoir:'personal',page:'index'},'earlier');
  call('contribute',{memoir:'personal',text:'Separate unsent concern.',sources:'own account'},'earlier');
  call('contribute',{memoir:'personal',text:'Preserve the grant-letter instruction as part of grant preparation.',sources:[1]});
  call('source',{memoir:'personal',title:"Fictional owner's message, 2026-10-12",excerpt:'Grant letters should also explain the requested research clearly.'});
  const second=call('send',{memoir:'personal'});
  assert.deepEqual(second.batches.map((p:any)=>[p.kind,p.items]),[['report',[2]]]);
  for(const p of [sent.batches[0].batch,second.batches[0].batch]){
   const wait=call('wait',{batch:p});
   assert.equal(wait.progress,'queued');assert.equal(wait.reply,undefined);
  }
  assert.equal(e.store.list('task').length,0,'observation must not launch or duplicate workers');
  assert.equal(call('unsent',{memoir:'personal'},'earlier').items.length,1,'another context’s item stays unsent');
 }finally{e.close();}
});
