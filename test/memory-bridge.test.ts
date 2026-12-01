import {encodeJson,refsCell} from '../src/content.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {serverInfo} from '../src/release.ts';
import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {MemoryBridge,pageHeadroom} from '../src/memory-bridge.ts';
import {workerTools} from '../src/runner.ts';
import {setup,worker,markdown,extendPage,prepare as prepareEngine} from './helpers.ts';
import {waitLimits} from '../src/batch-wait.ts';
import {MemoirTool} from '../src/memoir-tool.ts';
import {contentRevision} from '../src/pages.ts';
import {digest} from '../src/store.ts';
import {supportRule} from '../src/refusals.ts';
/** Synthetic in-process teaching projection through native offline UPDATE guards. */
function writeFixtureTeaching(e:Engine,p:{id:string;state:string;data:any}) {
 e.store.updateCorpus(()=>{const {json,refs}=encodeJson(e.store.db,p.data);e.store.db.prepare('UPDATE records SET state=?,data=?,refs=? WHERE id=?').run(p.state,json,refsCell(refs),p.id);e.store.generation++;});
}
const decode=(r:any)=>JSON.parse(r.content[0].text.split('\n')[0]);
function call(b:MemoryBridge,context:string,name:string,args:any={},key:string=crypto.randomUUID()){
 const scoped={...args};
 if(name!=='startup'&&!name.startsWith('goal_'))scoped.memoir??='memoir';
 for(const field of ['page','reference'])if(typeof scoped[field]==='string'){
  const p=b.engine.store.get(scoped[field]);if(p?.kind==='page'){scoped[field]=p.data.name;if(p.memoir==='system')scoped.memoir='system';}
 }
 return b.call(name,scoped,context,key);
}
function prepare(b:MemoryBridge,context:string){call(b,context,'read',{memoir:'system',page:'index'});call(b,context,'read',{memoir:'system',page:'external'});}
test('ordinary readers are unfunded, independent across helpers, and continue in a new bridge (D-524)',()=>{
 const {e,a,m}=setup();try{
  const beforeTasks=e.store.list('task').length,b=new MemoryBridge(e,a.token);
  assert.equal(decode(call(new MemoryBridge(e,'wrong'), 'x','status')).error,'unavailable');
  const first=decode(call(b,'main','read',{page:'sys_external'}));
  assert.equal(first.status,'withheld');assert.deepEqual(first.missing.map((p:any)=>p.page),['index']);
  prepare(b,'main');assert.equal(call(b,'main','read',{page:m.index}).isError,undefined);
  assert.equal(decode(call(b,'helper','read',{page:m.index})).error,'system_preparation');
  prepare(b,'helper');assert.equal(call(b,'helper','read',{page:m.index}).isError,undefined);
  const main=decode(call(b,'main','status')),helper=decode(call(b,'helper','status'));
  assert.equal(main.session,undefined);assert.equal(helper.session,undefined);
  // A restarted server's new bridge finds the same context's session: its reading holds.
  const resumed=new MemoryBridge(e,a.token);assert.equal(call(resumed,'main','read',{page:m.index}).isError,undefined);
  assert.equal(decode(call(resumed,'other','read',{page:m.index})).error,'system_preparation');
  assert.equal(decode(call(resumed,'main','status')).session,undefined);
  assert.equal(e.store.list('task').length,beforeTasks);
  assert.equal(JSON.stringify(b.list()).includes(a.token),false);
  assert.equal(JSON.stringify(main).includes(a.token),false);
 }finally{e.close();}
});
test('an explicitly read deferred index lets contributions through',()=>{
 const {e,a,m}=setup();try{
  const w=worker(e,m.memoir);prepareEngine(e,w.token,m.index);
  e.prepareEdit(w.token,m.index);const kiln=e.draft(w.token,null,markdown('Kiln','The kiln log records each firing so workshop users can distinguish a particular observation from a general operating rule. A firing entry belongs with its date and conditions, because a result from one setup may not describe another. This page is the equipment detail reached from the workshop index; the index supplies orientation while this record provides the narrower place to investigate kiln care. Keeping that route clear helps a reader decide whether the detail is relevant before opening it. New observations can refine the record without silently changing what an earlier firing established.'),crypto.randomUUID()).page;
  e.draft(w.token,m.index,markdown('Index',`This workshop guide introduces the shared equipment records and helps readers choose where to look for a particular detail. The workshop opens at nine, while equipment observations belong with the conditions under which someone recorded them. A reader planning a visit needs this general orientation before deciding which equipment guide to consult. Narrower records provide the place to compare observations without treating one result as a rule for every situation. The links below lead to those subjects and explain how each relates to workshop work.\n\n[[${kiln}]] explains kiln care.`),crypto.randomUUID());
  for(const target of [m.index,kiln])e.prepareEdit(w.token,target);e.publish(w.token,e.review(w.token,'Fixture','Create fictional pages.',[],crypto.randomUUID()).token,crypto.randomUUID());
  const b=new MemoryBridge(e,a.token);call(b,'deferred','startup',{indexes:false});
  assert.equal(decode(call(b,'deferred','read',{page:kiln})).status,'withheld');
  assert.match(call(b,'deferred','read',{page:'index'}).content[0].text,/# memoir \/ index/);
  assert.match(call(b,'deferred','read',{page:kiln}).content[0].text,/# memoir \/ kiln/);
  assert.deepEqual(decode(call(b,'deferred','contribute',{text:'A fictional problem.',sources:'own account'})),{item:1,sources:'own account'});
 }finally{e.close();}
});
const notice={title:'Fictional supplier email, 2026-10-12',excerpt:'Fenwick Mills now delivers only on Tuesdays; orders must arrive by noon the Thursday before.'};
const indexUpdate='The workshop record distinguishes the current orientation from the observations that led to it. A reader may already have consulted an earlier version while preparing a contribution, and that reading remains part of the account of what the reader knew. Later writing can improve the explanation without changing the earlier testimony or requiring the reader to reconstruct its session. New observations should therefore keep their supporting evidence and the route the contributor actually used. The ordinary scribe considers those observations against the current pages and explains what it saved. This note makes that separation between reader experience and later editorial reconciliation explicit.';
test('deferred startup omits the index until a read, and contributions wait for it (#465)',()=>{
 const {e,a,m}=setup();try{
  const b=new MemoryBridge(e,a.token,true),first=call(b,'scoped','startup',{indexes:false}).content[0].text;
  assert.deepEqual([...first.matchAll(/^# (.+)$/gm)].map(x=>x[1]).at(-1),'system / testing');
  assert.match(first,/Index deferred: /);assert.equal(first.includes(e.store.get(m.index)!.data.body),false);
  for(const [name,args] of [['source',{title:'Fictional note',excerpt:'Wait for the index.'}],['contribute',{text:'Wait.',sources:'own account'}]] as const)
   assert.equal(decode(call(b,'scoped',name,args)).error,'memoir_preparation');
  // Feedback chooses no destination; a send carries only what passed the check.
  assert.deepEqual(decode(call(b,'scoped','feedback',{text:'Clear so far.'})),{item:1});
  assert.deepEqual(decode(call(b,'scoped','send',{})),{batches:[],delivered:[1]});
  assert.match(call(b,'scoped','startup').content[0].text,/# memoir \/ index/);
  assert.equal(call(b,'scoped','source',{title:'Fictional note',excerpt:'Index read.'}).isError,undefined);
  // A contribution is sent once: a later republication of the index refuses
  // nothing and asks for no reread; the batch's trail keeps the revision this
  // context read, for the scribe to reconcile (decided 2026-10-27, #986).
  const read=e.page(m.index).revision;extendPage(e,m.memoir,m.index,markdown('Index',indexUpdate+'\n\n'+e.page(m.index).body));
  assert.notEqual(e.page(m.index).revision,read);assert.equal(e.store.list('publication').length,1);
  assert.deepEqual(decode(call(b,'scoped','contribute',{text:'A fictional problem.',sources:[1]})),{item:2,sources:[1]});
  assert.equal(call(b,'scoped','source',notice).content[0].text,JSON.stringify({source:2}));
  assert.deepEqual(decode(call(b,'scoped','contribute',{text:'Fenwick Mills delivers on Tuesdays.',sources:[2]})),{item:3,sources:[2]});
  assert.deepEqual(decode(call(b,'scoped','unsent')).items.map((i:any)=>i.kind),['report','report']);
  const sent=decode(call(b,'scoped','send')).batches;
  assert.deepEqual(sent.flatMap((x:any)=>e.store.get(x.batch)!.data.trail.filter((t:any)=>t.page===m.index).map((t:any)=>t.revision)),[read]);
  assert.equal(sent.length,1);assert.deepEqual(e.store.get(sent[0].batch)!.data.items.map((i:any)=>[i.item,i.kind]),[[2,'report'],[3,'report']]);
 }finally{e.close();}
});
test('a parallel group around a republication is one complete batch (#986)',()=>{
 const {e,a,m}=setup();try{
  const b=new MemoryBridge(e,a.token);prepare(b,'group');call(b,'group','read',{page:m.index});
  assert.deepEqual(decode(call(b,'group','source',notice)),{source:1});
  const read=e.page(m.index).revision;extendPage(e,m.memoir,m.index,markdown('Index',indexUpdate+'\n\n'+e.page(m.index).body));
  assert.notEqual(e.page(m.index).revision,read);assert.equal(e.store.list('publication').length,1);
  assert.deepEqual(decode(call(b,'group','contribute',{text:'Fenwick Mills delivers paper only on Tuesdays.',pages:['index'],sources:[1]})),{item:1,sources:[1]});
  const [batch]=decode(call(b,'group','send')).batches,record=e.store.get(batch.batch)!;
  assert.deepEqual(record.data.items.map((i:any)=>i.item),[1]);
  assert.deepEqual(record.data.trail.filter((t:any)=>t.page===m.index).map((t:any)=>t.revision),[read]);
  assert.ok(record.data.sources.some((x:string)=>e.store.get(x)!.data.content===notice.excerpt));
 }finally{e.close();}
});
test('unsent-item commands keep receipts, refuse reused keys and return lean results',()=>{
 const {e,a,m}=setup();try{
  const b=new MemoryBridge(e,a.token);prepare(b,'main');call(b,'main','read',{page:m.index});
  assert.deepEqual(decode(call(b,'main','source',notice)),{source:1});
  const args={text:'Fenwick Mills delivers paper only on Tuesdays.',pages:['index'],sources:[1]};
  const added=decode(call(b,'main','contribute',args,'add-once'));assert.deepEqual(added,{item:1,sources:[1]});
  assert.deepEqual(decode(call(b,'main','contribute',args,'add-once')),added);
  assert.equal(decode(call(b,'main','contribute',{...args,text:'Something else.'},'add-once')).error,'operation_key_reused');
  const listed=decode(call(b,'main','unsent'));
  assert.deepEqual(listed.items,[{item:1,kind:'report',text:args.text,pages:['index'],sources:[1]}]);
  assert.deepEqual(listed.sources,[{source:1,title:notice.title,characters:notice.excerpt.length}]);
  const sent=decode(call(b,'main','send',{},'send-once'));assert.deepEqual(decode(call(b,'main','send',{},'send-once')),sent);
  assert.deepEqual(Object.keys(sent).sort(),['batches','delivered']);assert.deepEqual(sent.batches[0].items,[1]);
  // A host repeats a send whose answer was lost as a new call (#114): no
  // second batch, and the refusal points at sent before adding again.
  const repeated=decode(call(b,'main','send'));assert.equal(repeated.error,'nothing_unsent');assert.match(repeated.message,/`sent`/);
  assert.deepEqual(decode(call(b,'main','sent')).batches.map((x:any)=>x.batch),[sent.batches[0].batch]);
  // The added source and the item's own, its sender's testimony.
  assert.equal(e.store.list('batch').length,1);assert.equal(e.store.list('report-source',{memoir:m.memoir}).length,2);assert.equal(e.store.list('source',{memoir:m.memoir}).length,0);
  const batch=sent.batches[0].batch,original=e.store.get(batch)!;
  assert.equal(original.data.kind,'report');assert.equal(original.state,'pending');assert.equal(original.data.sources.length,2);
  const waited=decode(call(b,'main','wait',{batch:batch}));
  assert.deepEqual({batch:waited.batch,progress:waited.progress},{batch:batch,progress:'queued'});assert.ok(waited.meaning);
  assert.equal(JSON.stringify(waited).includes(original.data.sources[0]),false,'no long internal IDs');
  assert.equal(b.list().some(t=>/^(publish|fund|configure|task_launch|task_wait|save|sourceAdmit|requestDraft|requestRead|requests)$/.test(t.name)),false);
  assert.equal(decode(call(b,'main','publish')).error,'invalid_arguments');
 }finally{e.close();}
});
test('a refused add or send leaves nothing behind',()=>{
 const {e,a,m}=setup();try{
  const b=new MemoryBridge(e,a.token);prepare(b,'main');call(b,'main','read',{page:m.index});
  const counts=()=>[e.store.list('source',{memoir:m.memoir}).length,e.store.list('message',{memoir:m.memoir}).length,e.store.list('batch').length];
  const before=counts();
  assert.deepEqual(decode(call(b,'main','contribute',{text:'Deliveries on Tuesdays only.',sources:'own account'})),{item:1,sources:'own account'});
  assert.deepEqual(counts(),before);assert.equal(decode(call(b,'main','unsent')).items.length,1);
  assert.equal(decode(call(b,'main','source',{title:'Notice',excerpt:'   '})).error,'text_required');
  assert.equal(decode(call(b,'main','source',{title:'Notice'})).error,'invalid_arguments');
  assert.equal(decode(call(b,'main','outcome',{text:'Not for outside contexts.'})).error,'invalid_arguments');
  assert.equal(decode(call(b,'main','contribute',{memoir:'system',text:'x',sources:'own account'})).error,'unavailable');
  assert.equal(decode(call(b,'main','unsent',{remove:{item:1,source:1}})).error,'unsent_entry');
  assert.deepEqual(decode(call(b,'main','unsent',{remove:{item:1}})),{removed:{item:1}});
  assert.equal(decode(call(b,'main','send')).error,'nothing_unsent');
  assert.deepEqual(counts(),before);
  // A fresh, unprepared context cannot add.
  assert.ok(decode(call(b,'fresh','source',notice)).error);
  assert.deepEqual(counts(),before);
 }finally{e.close();}
});
test('one argument name per concept; earlier spellings stay accepted (#262)',()=>{
 const {e,a,m}=setup();try{
  const b=new MemoryBridge(e,a.token);prepare(b,'main');call(b,'main','read',{page:m.index});
  const schema=(name:string)=>Object.keys(b.list().find(t=>t.name===name)!.inputSchema.properties).sort();
  // The owner's unsent items name an auxiliary memory as their memoir; a message, acting as editor, addresses an account.
  assert.deepEqual(schema('contribute'),['memoir','pages','sources','text']);assert.deepEqual(schema('message'),['memoir','pages','text','to']);assert.deepEqual(schema('source'),['excerpt','memoir','title']);
  assert.deepEqual(schema('unsent'),['memoir','remove']);assert.deepEqual(schema('send'),['memoir']);assert.deepEqual(schema('wait'),['batch','memoir']);
  assert.deepEqual(b.list().filter(t=>Object.hasOwn(t.inputSchema.properties,'memory')).map(t=>t.name),[]);
  // Current publication-token aliases remain supported independently of retired contribution names.
  const tools=workerTools(undefined,'','report'),prepared=(name:string,args:any)=>tools.find(t=>t.name===name)!.prepareArguments!(args);
  assert.deepEqual(prepared('publication_commit',{review:'r'}),{token:'r'});
  assert.deepEqual(prepared('publication_review_part',{review:'r',offset:0}),{token:'r',offset:0});
  // The editor names its auxiliary memories as memoirs too; the retired field's refusal says so (#742).
  const managing=workerTools(undefined,'','editor'),fields=(name:string)=>Object.keys((managing.find(t=>t.name===name)!.parameters as any).properties).sort();
  assert.deepEqual(managing.filter(t=>Object.hasOwn((t.parameters as any).properties,'memory')).map(t=>t.name),[]);
  for(const name of ['contribute','unsent'])assert.ok(fields(name).includes('memoir'),name);
  assert.deepEqual(fields('source'),['excerpt','memoir','title']);assert.equal(managing.some(t=>t.name==='editor_scribe_launch'),false);
  assert.throws(()=>managing.find(t=>t.name==='contribute')!.prepareArguments!({memory:'editor',text:'x'}),
   (error:any)=>JSON.parse(error.message).message.endsWith('memory is retired: name the memoir instead, such as personal-editor-memory.'));
 }finally{e.close();}
});
test('find searches the system pages this context may read, apart from its memoir (#558)',async()=>{
 const {e,a}=setup();try{
  const b=new MemoryBridge(e,a.token);prepare(b,'main');
  const find=async(memoir:string,query:string)=>decode(await b.callAsync('find',{memoir,query},'main',crypto.randomUUID()));
  // Both indexes mention knowledge; each search stays inside its memoir.
  assert.deepEqual((await find('system','knowledge')).matches.map((p:any)=>[p.page,p.title]),[['index','Memoir']]);
  assert.deepEqual((await find('memoir','knowledge')).matches.map((p:any)=>[p.page,p.title]),[['index','Index']]);
  // The read gate decides: every match reads, a retired system page is neither found nor read.
  const found=(await find('system','fixture')).matches.map((p:any)=>p.page);assert.ok(found.length>1);
  for(const page of found)assert.equal(call(b,'main','read',{memoir:'system',page}).isError,undefined);
  const retired=e.store.get('sys_dated-review')!;retired.state='retired';writeFixtureTeaching(e,retired);
  assert.deepEqual((await find('system','dated')).matches,[]);
  assert.equal(call(b,'main','read',{memoir:'system',page:'dated-review'}).isError,true);
  const credential=e.store.get(digest(a.token))!;credential.state='revoked';e.store.put(credential);
  assert.equal((await find('system','knowledge')).error,'unavailable');
 }finally{e.close();}
});
test('arguments cannot choose another reader; account results stay bounded',()=>{
 const {e,a,m}=setup();try{
  const b=new MemoryBridge(e,a.token),args={memoir:'system',page:'index'};
  // The host supplies the context; a model argument naming one is refused.
  for(const field of ['_memoirContext','context','session'])assert.equal(decode(b.call('read',{...args,[field]:'helper'},'main','first')).error,'invalid_arguments');
  assert.equal(decode(b.call('status',args,'main','second')).error,'invalid_arguments');
  prepare(b,'main');call(b,'main','read',{page:m.index});
  const found=decode(call(b,'main','find',{memoir:'memoir',query:'knowledge'}));
  assert.equal(Array.isArray(found.matches),true);assert.ok(found.coverage);
  const batches:string[]=[];
  for(let n=0;n<23;n++){
   assert.deepEqual(decode(call(b,'main','contribute',{text:`Fictional concern ${n}.`,sources:'own account'})),{item:n+1,sources:'own account'});
   const sent=decode(call(b,'main','send'));assert.equal(sent.batches.length,1);const batch=sent.batches[0].batch;batches.push(batch);
   // Actual replies make room under the ten-unanswered-report cap. The first
   // reply is deliberately long so pagination must omit its complete body.
   if(n<13){const w=worker(e,m.memoir,batch),item=e.store.get(batch)!.data.items[0].item;
    e.batches.confirm(w.token,{item,result:'unchanged',reason:n===0?'Long reply '.repeat(3000):'Retained the fictional observation without a page change.'},crypto.randomUUID());
    e.tasks.finish(w.token,'success','Recorded the observation.',crypto.randomUUID());assert.equal(e.store.get(batch)!.state,'replied');}
  }
  assert.equal(e.store.list('batch').filter(r=>r.state==='pending').length,10);
  assert.deepEqual(decode(call(b,'main','contribute',{text:'One more pending report.',sources:'own account'})),{item:24,sources:'own account'});
  assert.equal(decode(call(b,'main','send')).error,'bulk_import_unsupported');assert.equal(e.store.list('batch').length,23);
  assert.deepEqual(decode(call(b,'main','unsent',{remove:{item:24}})),{removed:{item:24}});
  const restarted=new MemoryBridge(e,a.token);prepare(restarted,'new');
  const state=decode(call(restarted,'new','status'));assert.equal(state.requests,undefined);
  const page=decode(call(restarted,'new','sent'));assert.equal(page.batches.length,20);assert.equal(page.batches[0].batch,batches[22]);assert.ok(page.next);
  assert.equal(page.meanings.queued!==undefined,true);
  const rest=decode(call(restarted,'new','sent',{after:page.next}));assert.equal(rest.batches.length,3);assert.equal(rest.next,null);
  assert.deepEqual([...page.batches,...rest.batches].map((x:any)=>x.batch),batches.toReversed(),'pagination preserves every batch exactly once in newest-first order');
  const foreign=e.createAccount(m.memoir,'Other'),foreignBridge=new MemoryBridge(e,foreign.token);prepare(foreignBridge,'other');
  assert.equal(decode(call(foreignBridge,'other','sent')).batches.length,0);
  const batch=batches[0],record=e.store.get(batch)!;
  assert.equal(record.state,'replied');assert.ok(record.data.reply.text.length>=30000);
  assert.equal(e.store.get(record.data.reply.task)!.state,'finished','the long reply came from completed native work');
  const listed=call(restarted,'new','sent',{after:page.next});assert.ok(listed.content[0].text.length<2000,'the list carries no reply bodies');
  const waited=decode(call(restarted,'new','wait',{batch:batch}));assert.equal(waited.progress,'completed');assert.equal(waited.reply,record.data.reply.text);
  assert.equal(decode(call(foreignBridge,'other','wait',{batch:batch})).error,'unavailable');
 }finally{e.close();}
});
test('an unavailable relevant page has an actionable reason without exposing another memoir',()=>{
 const {e,a,m}=setup();try{
  const b=new MemoryBridge(e,a.token);prepare(b,'main');call(b,'main','read',{page:m.index});
  const refused=decode(call(b,'main','contribute',{text:'Keep the deadline.',pages:['absent-page'],sources:'own account'}));
  assert.equal(refused.error,'relevant_page');assert.match(refused.reason,/no current page by that name/);
  assert.deepEqual(decode(call(b,'main','unsent')).items,[]);
  // A missing foreign memoir is uniformly unavailable in this native unit.
  assert.equal(decode(call(b,'main','contribute',{memoir:'private-other',text:'x',pages:['index'],sources:'own account'})).error,'memoir_unavailable');
  const scoped=decode(call(b,'main','contribute',{text:'x',pages:['private-other-memoir:index'],sources:'own account'}));
  assert.equal(scoped.error,'relevant_page');assert.match(scoped.reason,/cannot link to a memoir named/);
  const status=decode(call(b,'main','status'));assert.equal(status.index,'index');
  assert.deepEqual(decode(call(b,'main','contribute',{text:'Keep the deadline.',pages:[status.index],sources:'own account'})),{item:1,sources:'own account'});
 }finally{e.close();}
});
test('ordinary problem reporting sends a report without a closing phase or ending reading',()=>{
 const {e,a,m}=setup();try{
  const b=new MemoryBridge(e,a.token);prepare(b,'reporter');call(b,'reporter','read',{page:m.index});
  assert.deepEqual(decode(call(b,'reporter','contribute',{text:'I was planning the fictional setup. The index did not explain which route held the room guidance.',pages:['index'],sources:'own account'})),{item:1,sources:'own account'});
  const sent=decode(call(b,'reporter','send'));assert.deepEqual(sent.batches.map((p:any)=>p.kind),['report']);
  const original=e.store.get(sent.batches[0].batch)!;
  assert.equal(original.state,'pending');assert.equal(original.data.kind,'report');
  assert.equal(call(b,'reporter','read',{page:m.index}).isError,undefined);
  assert.equal(e.store.list('task').length,0);
 }finally{e.close();}
});
test('wait takes its memoir from the batch and still refuses a mismatch',async()=>{
 const {e,a,m}=setup();try{
  const b=new MemoryBridge(e,a.token);prepare(b,'main');call(b,'main','read',{page:m.index});
  call(b,'main','source',notice);call(b,'main','contribute',{text:'Deliveries on Tuesdays only.',sources:[1]});
  const batch=decode(call(b,'main','send')).batches[0].batch;
  assert.equal(decode(b.call('wait',{batch:batch},'main',crypto.randomUUID())).progress,'queued');
  assert.equal(decode(b.call('wait',{memoir:'system',batch:batch},'main',crypto.randomUUID())).error,'unavailable');
  assert.equal(decode(b.call('wait',{batch:'p-unknown'},'main',crypto.randomUUID())).error,'unavailable');
  assert.equal(decode(b.call('wait',{},'main',crypto.randomUUID())).error,'invalid_arguments');
  // Commands without a batch handle still need memoir.
  assert.equal(decode(b.call('unsent',{},'main',crypto.randomUUID())).error,'invalid_arguments');
  const bound=waitLimits.boundMs;waitLimits.boundMs=200;
  const waited=decode(await b.callAsync('wait',{batch:batch},'main',crypto.randomUUID()));waitLimits.boundMs=bound;
  assert.equal(waited.progress,'queued');assert.match(waited.next,/Call wait again/);
  // A recorded reply returns at once.
  const w=worker(e,m.memoir,batch);e.batches.confirm(w.token,{item:1,result:'not_saved',reason:'Already known.'},crypto.randomUUID());e.tasks.finish(w.token,'success','Nothing new.',crypto.randomUUID());
  const answered=decode(await b.callAsync('wait',{batch:batch},'main',crypto.randomUUID()));
  assert.equal(answered.progress,'completed');assert.equal(answered.reply,'Nothing new.\n\nItem 1: not saved: Already known.');assert.equal(answered.next,undefined);
 }finally{e.close();}
});
// Retired shared-Store workflow; native unit owners retain current protection assertions.

test('unsent-item commands are memoir commands with help',async()=>{
 const {e,a,m}=setup(),b=new MemoryBridge(e,a.token);
 const tool=new MemoirTool({list:async()=>({tools:b.list()}),call:async(name,args,context,id)=>b.call(name,args,context,id)});
 try{
  prepare(b,'tool');call(b,'tool','read',{page:m.index});
  const help=async(command:string)=>JSON.parse((await tool.call('help',{command},'tool',crypto.randomUUID())).content[0].text);
  const add=await help('contribute');assert.deepEqual(add.required.sort(),['memoir','sources','text']);assert.deepEqual(add.teaching,{memoir:'system',page:'report-help'});
  assert.deepEqual((await help('source')).teaching,{memoir:'system',page:'source-help'});
  assert.deepEqual((await help('send')).required,['memoir']);assert.deepEqual((await help('wait')).required,['batch']);
  const added=JSON.parse((await tool.call('contribute',{memoir:'memoir',text:'The index hides the supplier page.',sources:'own account'},'tool',crypto.randomUUID())).content[0].text);
  assert.deepEqual(added,{item:1,sources:'own account'});
  const unstated=JSON.parse((await tool.call('contribute',{memoir:'memoir',text:'The index hides the supplier page.'},'tool',crypto.randomUUID())).content[0].text);
  assert.equal(unstated.error,'invalid_arguments');assert.ok(unstated.message.startsWith(supportRule));
 }finally{e.close();}
});
const update=(e:Engine,page:string,text:string)=>{const p=e.store.get(page)!;p.data.body+=text;p.data.revision=contentRevision(p.data);writeFixtureTeaching(e,p);};
test('an instruction update keeps a committed lost send answer and tells the next new call once (#868)',()=>{
 const {e,a}=setup();try{
  const b=new MemoryBridge(e,a.token);
  const startup=call(b,'upgrade','startup',{},'startup');
  assert.equal(startup.isError,undefined);
  assert.deepEqual(decode(call(b,'upgrade','source',{title:'Fictional statement',excerpt:'The launch was postponed.'},'source')),{source:1});
  assert.deepEqual(decode(call(b,'upgrade','contribute',{text:'A fictional launch was postponed.',pages:['index'],sources:[1]},'item')),{item:1,sources:[1]});
  const sent=call(b,'upgrade','send',{},'sent-once');
  assert.equal(sent.isError,undefined,JSON.stringify(sent));
  const accepted=decode(sent);assert.equal(accepted.batches.length,1);
  const retained=e.store.get(accepted.batches[0].batch)!;assert.deepEqual(retained.data.items.map((i:any)=>[i.item,i.kind]),[[1,'report']]);
  assert.ok(retained.data.sources.some((id:string)=>e.store.get(id)!.data.content==='The launch was postponed.'));
  // Simulate an authorized release revision; release atomicity has its own tests.
  update(e,'sys_external',' Updated role teaching.');
  assert.deepEqual(call(b,'upgrade','startup',{},'startup'),startup,'lost startup answers retain the exact delivered payload');
  assert.deepEqual(call(b,'upgrade','send',{},'sent-once'),sent,'the committed send result survives an instruction update');
  const report={text:'A new fictional observation.',sources:'own account'};
  const first=call(b,'upgrade','contribute',report,'new-report'),added=decode(first);
  assert.equal(added.item,2,'the call ran');
  assert.match(added.memoirUpdated,/^Memoir was updated .* \[\[system:external\]\]\.$/);
  assert.ok(added.memoirUpdated.replace(/\[\[[^\]]*\]\]/g,'').split(/\s+/).filter(Boolean).length<=45,'the notice stays short');
  assert.doesNotMatch(JSON.stringify(first),/Updated role teaching|sys_/,'the pages are named, not delivered');
  assert.deepEqual(call(b,'upgrade','contribute',report,'new-report'),first,'a lost answer replays with its notice');
  assert.deepEqual(decode(call(b,'upgrade','contribute',{text:'Another fictional observation.',sources:'own account'})),{item:3,sources:'own account'},'the notice comes once');
  assert.equal(e.store.list('batch').length,1,'the old send was not duplicated');
 }finally{e.close();}
});
test('serialized sibling calls after an instruction update all run, whatever their gap (#868)',()=>{
 let clock=Date.parse('2026-10-22T09:00:00Z');
 const {e,a}=setup(()=>new Date(clock).toISOString());try{
  const b=new MemoryBridge(e,a.token);
  call(b,'group','startup',{},'startup');
  // An argument the schema does not take is refused the same way before and after an update.
  const renamed={title:'Fictional delivery note',content:'The fictional crate arrived on Tuesday.'};
  const ordinary=call(b,'group','source',renamed);
  update(e,'sys_external',' Updated role teaching.');
  assert.deepEqual(call(b,'group','source',renamed),ordinary);assert.equal(decode(ordinary).error,'invalid_arguments');
  const source={title:'Fictional delivery note',excerpt:'The fictional crate arrived on Tuesday.'};
  const memory={text:'The fictional crate arrived on Tuesday.',pages:['index'],sources:[1]};
  // Claude Code runs a batch's calls one after another, each while the next is still written.
  const group=[call(b,'group','source',source),(clock+=8000,call(b,'group','contribute',memory)),(clock+=8000,call(b,'group','send',{}))].map(decode);
  assert.equal(group[0].isError,undefined);assert.match(group[0].memoirUpdated,/\[\[system:external\]\]/);
  assert.deepEqual(group[1],{item:1,sources:[1]});assert.equal(group[2].batches.length,1);assert.equal(group[2].memoirUpdated,undefined);
  assert.equal(e.store.list('batch').length,1,'the whole group took effect');
  assert.doesNotMatch(JSON.stringify(group),/instructions_updated|has not run/);
  // A restarted server's bridge remembers the notice; a later release brings a new one.
  const restarted=new MemoryBridge(e,a.token);
  assert.equal(decode(call(restarted,'group','unsent')).memoirUpdated,undefined);
  update(e,'sys_external',' A second fictional update.');
  const read=call(restarted,'group','read',{page:'index'}).content[0].text;
  assert.match(read,/^Memoir was updated .*\[\[system:external\]\]\.\n\n/,'a page read leads with the notice');
  // Rereading the changed page leaves nothing to tell.
  call(restarted,'group','read',{page:'sys_external'});update(e,'sys_external',' A third fictional update.');
  assert.match(decode(call(restarted,'group','unsent')).memoirUpdated,/\[\[system:external\]\]/);
 }finally{e.close();}
});
// Retired shared-Store workflow; native unit owners retain current protection assertions.
