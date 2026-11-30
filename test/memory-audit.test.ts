import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {MemoryBridge,pageHeadroom} from '../src/memory-bridge.ts';
import {setup,worker,prepare,markdown as pageMarkdown,source as admit,fixtureScribe,confirmAll} from './helpers.ts';
import {shortHandles,resolveHandle,resolveArguments} from '../src/handles.ts';
import {recordAvailabilityIncident} from '../src/availability.ts';
const key=()=>crypto.randomUUID();
const background:Record<string,string>={
 Index:'The workshop retains delivery arrangements so volunteers can prepare shared sessions from the same account of what suppliers have said. Its planning records distinguish a stated deadline from an inference about what will happen on the day. Detailed instructions keep their original support and can be investigated when a later question arises. The index gives readers enough orientation to find that detail without treating a navigation summary as a replacement for the supplier’s words. Earlier versions remain useful for understanding how the arrangements were represented before a correction or reorganization.',
 Delivery:'Delivery planning connects the supplier’s stated timing with the workshop’s preparations for receiving materials. Volunteers need to distinguish what the supplier explicitly said from any assumptions about travel, unloading or availability. This record keeps the supplied instruction with its evidence so a future reader can investigate the wording and the circumstances in which it entered memory. A deadline recorded here does not establish that a particular delivery occurred, and later navigation changes should preserve both that distinction and the original statement supporting the plan.',
};
function markdown(title:string,body:string){return pageMarkdown(title,background[title]+'\n\n'+body);}
const decode=(out:any)=>JSON.parse(out.content[0].text.split('\n')[0]);
function client(e:Engine,credential:string,context=key()){
 const bridge=new MemoryBridge(e,credential);
 const raw=(name:string,args:any={})=>{args={memoir:'memoir',...args};for(const field of ['page','reference'])if(typeof args[field]==='string'){const p=e.store.get(args[field]);if(p?.kind==='page'){args[field]=p.data.name;if(p.memoir==='system')args.memoir='system';}}return bridge.call(name,args,context,key());};
 const call=(name:string,args:any={})=>{const result=raw(name,args);return name==='read'&&!result.isError&&result.content[0].text.startsWith('# ')?{status:'delivered'}:decode(result);};
 for(const page of ['index','external'])call('read',{memoir:'system',page});
 return {bridge,raw,call};
}
function save(e:Engine,token:string,sources:string[]=[]){
 const review=e.review(token,'Preserve fictional instructions','Keep the supplied meaning available.',sources,key());
 return e.publish(token,review.token,key()).publication;
}
function fixture(){
 const f=setup(),{e,m,s}=f;
 const quote='The supplier says deliveries end at 17:00.';
 const source=admit(e,s.token,'Fictional supplier notice',quote);
 const w=worker(e,m.memoir);prepare(e,w.token,m.index);
 e.prepareEdit(w.token,e.store.unit.ordinary.root);const page=e.draft(w.token,null,markdown('Delivery',`Delivery instructions help plan workshop setup.\n\n${quote}[^1]\n\n[^1]: ${source}`),key()).page;
 e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index','Workshop delivery instructions are available here.\n\n[[delivery]] explains the deadline.\n\n'+'Background for setup. '.repeat(430)),key());
 e.prepareEdit(w.token,page);const publication=save(e,w.token,[source]);e.tasks.finish(w.token,'success','Saved the supplier notice.',key());
 return {...f,page,quote,source,publication,task:w.task};
}
function historical(c:ReturnType<typeof client>,page:string,snapshot:string,memoir='memoir'):any{
 let out=c.call('history_read',{memoir,page,snapshot});
 if(out.status==='withheld'){for(const p of out.missing)historical(c,p.page,snapshot,memoir);out=c.call('history_read',{memoir,page,snapshot});}
 assert.equal(out.status,'delivered');return out;
}
/** Send one report batch through the ordinary bridge; returns its batch ID. */
const report=(c:ReturnType<typeof client>,text:string)=>{const added=c.call('contribute',{text,sources:'own account'});assert.ok(added.item,JSON.stringify(added));const sent=c.call('send');assert.equal(sent.batches?.length,1,JSON.stringify(sent));return sent.batches[0].batch as string;};
function complete(e:Engine,memoir:string,batch:string,reply='Handled.'){
 const w=worker(e,memoir,resolveHandle(e.store,batch) as string);e.batches.read(w.token);confirmAll(e,w.token);e.tasks.finish(w.token,'success',reply,key());return w;
}
test('batch discovery lists this account\'s batches newest first in bounded pages without delivering replies',()=>{
 const {e,m,a}=setup();try{
  const c=client(e,a.token);c.call('read',{page:m.index});
  // Completed native reports build older history without bypassing the ten-unanswered cap.
  const ids:string[]=[];for(let n=0;n<23;n++){const id=report(c,`Concern ${n}: `+'context '.repeat(60));ids.push(id);if(n<14)complete(e,m.memoir,id,n===0?'Full outcome '.repeat(300):'Handled.');}
  const first=e.store.get(resolveHandle(e.store,ids[0]) as string)!;
  const writes=e.store.writes;
  const listed=c.call('sent');assert.equal(listed.batches.length,20);
  assert.deepEqual(listed.batches.map((p:any)=>p.batch),ids.slice(3).reverse());assert.deepEqual(listed.batches[0].items,[23]);
  assert.equal(JSON.stringify(listed).includes('Full outcome'),false);assert.equal(listed.meanings.queued!==undefined,true);
  const rest=c.call('sent',{after:listed.next});assert.deepEqual(rest.batches.map((p:any)=>p.batch),ids.slice(0,3).reverse());assert.equal(rest.next,null);
  assert.doesNotMatch(JSON.stringify(rest),/Full outcome/);
  for(const batch of [...listed.batches,...rest.batches])assert.equal('reply' in batch,false);
  assert.equal(rest.batches.at(-1).progress,'completed');
  assert.equal(c.call('wait',{batch:ids[0]}).reply,first.data.reply.text);
  assert.equal(e.store.writes,writes);assert.equal(e.store.get(first.id)!.state,'replied');
  const other=e.createAccount(m.memoir,'Separate same-memoir account'),foreign=client(e,other.token);
  assert.equal(foreign.call('sent').batches.length,0);assert.equal(foreign.call('sent',{after:listed.next}).error,'unavailable');
  assert.equal(foreign.call('wait',{batch:ids[0]}).error,'unavailable');
  const newer=report(c,'Newly inserted concern.');
  assert.equal(c.call('sent').batches[0].batch,newer);assert.deepEqual(c.call('sent',{after:listed.next}).batches,rest.batches);
 }finally{e.close();}
});
test('older pending batches stay reachable after many newer ones, through the account index',()=>{
 const {e,m,a}=setup();try{
  const c=client(e,a.token);c.call('read',{page:m.index});
  const old=report(c,'Still needs investigation.');
  for(let n=0;n<25;n++)complete(e,m.memoir,report(c,`Later concern ${n}.`));
  const page=c.call('sent');assert.equal(page.batches.some((p:any)=>p.batch===old),false);
  const later=c.call('sent',{after:page.next});assert.deepEqual(later.batches.at(-1),{...later.batches.at(-1),batch:old,progress:'queued'});
  const plan=e.store.db.prepare("EXPLAIN QUERY PLAN SELECT id FROM records INDEXED BY records_actor WHERE kind='batch' AND actor=? AND state=? AND rowid<? ORDER BY rowid DESC LIMIT 21").all(a.account,'pending',Number.MAX_SAFE_INTEGER);
  assert.match(JSON.stringify(plan),/records_actor/);assert.doesNotMatch(JSON.stringify(plan),/TEMP B-TREE/);
 }finally{e.close();}
});
for(const halt of ['integrity','incident','restore'] as const)test(`ordinary failure discovery works during a processing pause; ${halt} halt refuses without losing answers`,()=>{
 const {e,m,a,s}=setup();try{
  const c=client(e,a.token);c.call('read',{page:m.index});
  const batches=[0,1].map(n=>report(c,`Fictional concern ${n}.`));
  complete(e,m.memoir,batches[0],'An answer recorded before the failure.');
  const w=worker(e,m.memoir,resolveHandle(e.store,batches[1]) as string,'report');e.tasks.failTask(w.task,'PRIVATE_HOST_REASON');
  const failed=c.call('wait',{batch:batches[1]});assert.equal(failed.progress,'needs_attention');assert.equal(failed.reply,undefined);
  assert.match(c.call('wait',{batch:batches[0]}).reply,/^An answer recorded before the failure\./);
  assert.equal(c.call('sent').batches.find((p:any)=>p.batch===batches[1]).progress,'needs_attention');
  const notices=c.call('failure_notices',{limit:1});assert.equal(notices.items[0].task,shortHandles(e.store,w.task));assert.equal(notices.items[0].replyRequired,false);
  assert.equal(c.call('task_history',{task:w.task,type:'failed'}).error,'unavailable');
  const failedEvent=e.store.db.prepare("SELECT seq FROM events WHERE subject=? AND type='failed'").get(w.task)!;
  assert.equal(c.call('task_history_event',{task:w.task,event:failedEvent.seq}).error,'unavailable');
  const stranger=e.createAccount(m.memoir,'Stranger');assert.deepEqual(client(e,stranger.token).call('failure_notices').items,[]);
  const failedTask=fixtureScribe(e,m.memoir,{assignment:'Fictional failure.'},key()).task;e.tasks.failTask(failedTask,'OTHER_PRIVATE_REASON');
  const visible=c.call('task_history',{task:failedTask,type:'failed'}).events[0];
  const body=c.call('task_history_event',{task:failedTask,event:visible.seq});
  assert.doesNotMatch(body.text,/OTHER_PRIVATE_REASON/);assert.match(body.text,/private host diagnostics/);
  recordAvailabilityIncident(e.store,{memoir:m.memoir,state:'processing_paused',code:'fictional_capacity',origin:'memory-audit',at:e.now()});
  const paused=c.call('failure_notices',{limit:1});assert.deepEqual(paused.items,notices.items);assert.equal(paused.next,notices.items[0].cursor);
  const remaining=c.call('failure_notices',{after:paused.next,limit:1});assert.equal(remaining.items[0].task,shortHandles(e.store,failedTask));assert.equal(remaining.next,null);assert.doesNotMatch(JSON.stringify(remaining),/PRIVATE/);
  assert.match(c.call('wait',{batch:batches[0]}).reply,/^An answer recorded before the failure\./);
  assert.equal(c.call('read',{page:m.index}).status,'delivered');
  assert.equal(e.tasks.failureNotices(s.token,Number(paused.next),1).items[0].task,failedTask);
  if(halt==='incident')recordAvailabilityIncident(e.store,{memoir:m.memoir,state:'unavailable',code:'PRIVATE_INCIDENT_REASON',origin:'memory-audit',at:e.now()});
  else e.store.db.prepare('INSERT INTO config VALUES(?,?)').run(halt==='integrity'?'integrity-halt':'restore-hold',JSON.stringify({reason:'PRIVATE_INTEGRITY_REASON'}));
  const retained=()=>({tasks:e.store.list('task'),messages:e.store.list('message'),batches:e.store.list('batch'),incidents:e.store.list('incident'),config:e.store.db.prepare('SELECT * FROM config ORDER BY key').all()});
  const before=retained();
  const writes=e.store.writes,afterHalt=c.call('failure_notices',{limit:1});
  // Current availability policy stops ordinary inspection; retained host evidence survives.
  assert.throws(()=>e.tasks.failureNotices(s.token),{code:'memoir_unavailable'});
  assert.equal(afterHalt.error,'memoir_unavailable');assert.equal(JSON.stringify(afterHalt).includes('PRIVATE'),false);
  assert.deepEqual(c.call('wait',{batch:batches[0]}),afterHalt);assert.deepEqual(c.call('read',{page:m.index}),afterHalt);
  assert.equal(e.store.writes,writes);assert.deepEqual(retained(),before);
  assert.equal(e.store.list('task').length,3);assert.equal(e.store.get(resolveHandle(e.store,batches[0]) as string)!.state,'replied');
 }finally{e.close();}
});
test('ordinary audit follows publication, historical preparation and chunked work without current-page credit',()=>{
 const f=fixture(),{e,a,m,page,quote,source,task,publication}=f;try{
  const c=client(e,a.token);assert.equal(c.call('page_history',{page}).error,'history_preparation');
  const missing=c.call('passage_history',{page,quote});assert.equal(missing.error,'history_preparation');assert.equal(missing.nextRead.operation,'read');
  c.call('read',{page:m.index});c.call('read',{page});
  const boundary=c.call('passage_history',{page,quote});assert.equal(boundary.publication,shortHandles(e.store,publication));
  const change=c.call('publication_read',{publication:boundary.publication});assert.deepEqual(change.sources,[shortHandles(e.store,source)]);assert.equal(change.task,shortHandles(e.store,task));assert.equal('grants' in change,false);
  const snapshot=change.changes.find((x:any)=>x.page==='delivery').revision;
  const fresh=client(e,a.token);const withheld=fresh.call('history_read',{page,snapshot});assert.equal(withheld.status,'withheld');assert.equal(withheld.missing[0].page,'index');
  historical(fresh,m.index,snapshot);const full=fresh.raw('history_read',{page,snapshot});assert.equal(decode(full).currentReadingCredit,false);
  assert.match(full.content[0].text,/# memoir \/ delivery/);assert.match(full.content[0].text,/The supplier says/);assert.doesNotMatch(full.content[0].text,/\[\^1\]:/);
  assert.equal(decode(full).references['1'],shortHandles(e.store,source));assert.equal(JSON.parse(fresh.raw('read',{page}).content[0].text).status,'withheld');fresh.raw('read',{page:'index'});assert.match(fresh.raw('read',{page}).content[0].text,/# memoir \/ delivery/);
  assert.equal(fresh.bridge.list().find(t=>t.name==='history_read')!._meta!['anthropic/maxResultSizeChars'],pageHeadroom);
  const inspected=c.call('task_inspect',{task});assert.equal(inspected.completion,'Saved the supplier notice.');assert.equal('events' in inspected,false);
  const first=c.call('task_history',{task,limit:1});assert.equal(first.events.length,1);assert.ok(first.next);assert.equal(first.reading,'event_metadata_only');
  const next=c.call('task_history',{task,after:first.next,limit:1});assert.ok(next.events[0].seq>first.events[0].seq);
  const list=c.call('task_history',{task,type:'publication'});assert.equal(list.events.length,1);
  // Recorded types come with every page; a guessed type says it matches nothing (#361).
  assert.equal(list.eventTypes.publication,1);assert.deepEqual(list.typeFilter,{type:'publication',taskEvents:1});assert.equal('typeFilter' in first,false);
  assert.equal(Object.values(first.eventTypes as Record<string,number>).reduce((a,b)=>a+b),c.call('task_history',{task,limit:100}).events.length);
  const guessed=c.call('task_history',{task,type:'task_failure'});assert.deepEqual(guessed.events,[]);assert.deepEqual(guessed.typeFilter,{type:'task_failure',taskEvents:0});assert.deepEqual(guessed.eventTypes,first.eventTypes);
  const event=list.events[0].seq;let offset=0,text='';for(;;){const out=c.call('task_history_event',{task,event,offset,limit:17});text+=out.text;if(out.nextOffset===null){assert.equal(text.length,out.totalCharacters);break;}offset=out.nextOffset;}
  assert.equal(JSON.parse(text).publication,publication);assert.equal(c.call('task_history_event',{task,event,offset:text.length+1}).error,'history_window');
  // The seq task_history lists is accepted under its own name (#762).
  assert.equal(c.call('task_history_event',{task,seq:event,limit:17}).text,c.call('task_history_event',{task,event,limit:17}).text);
  assert.equal(c.call('task_history',{task,limit:101}).error,'invalid_arguments');
 }finally{e.close();}
});
test('outside results show stable short handles; arguments accept them or the long IDs',()=>{
 const f=fixture(),{e,a,m,page,source,task,publication}=f;try{
  const c=client(e,a.token);c.call('read',{page:m.index});c.call('read',{page});
  const long=/\b(task|pub|rev|s)_[0-9a-f]{32}\b/;
  const history=c.call('page_history',{page});assert.doesNotMatch(JSON.stringify(history),long);
  const [latest]=history.revisions;assert.match(latest.revision,/^r-[a-z0-9]{6}$/);assert.equal(latest.publication,shortHandles(e.store,publication));
  assert.deepEqual(c.call('page_history',{page}),history);
  const change=c.call('publication_read',{publication:latest.publication});assert.doesNotMatch(JSON.stringify(change),long);
  assert.match(latest.publication,/^e-[a-z0-9]{6}$/);assert.match(change.task,/^t-[a-z0-9]{6}$/);assert.deepEqual(c.call('publication_read',{publication}),change);
  assert.equal(c.call('task_inspect',{task:change.task}).completion,'Saved the supplier notice.');assert.equal(c.call('task_inspect',{task}).id,change.task);
  const fresh=client(e,a.token);historical(fresh,m.index,latest.revision);assert.equal(historical(fresh,page,resolveHandle(e.store,latest.revision) as string).snapshot,latest.revision);
  const located=c.call('source_reference',{page:'delivery',reference:'1',locate:true}).source;
  assert.equal('origin' in located,false);assert.match(located.source,/^s-[a-z0-9]{6}$/);assert.match(located.version,/^v-[a-z0-9]{6}$/);assert.equal(located.source,shortHandles(e.store,source));
  assert.equal(c.call('source_passage',{source:located.source,version:located.version,limit:12}).text,'The supplier');
  assert.equal(c.call('source_passage',{source,version:located.contentSha256,limit:12}).text,'The supplier');
  // A handle names nothing beyond its target: another memoir's reader is refused alike.
  const independent=setup(),foreign=client(independent.e,independent.a.token);
  assert.equal(foreign.call('publication_read',{publication:latest.publication}).error,'unavailable');
  assert.equal(foreign.call('task_inspect',{task:change.task}).error,'unavailable');independent.e.close();
 }finally{e.close();}
});
test('arguments resolve handles under handled names at any depth and nowhere else (#806)',()=>{
 const f=fixture(),{e,m,task,source,publication}=f;try{
  const [t,s,p]=[task,source,publication].map(id=>shortHandles(e.store,id));
  assert.deepEqual(resolveArguments(e.store,{
   waitForMaintenance:[{page:m.index,task:t,revision:'r'}],sources:[s,source],publication:p,
   edits:[{old:t,new:s}],source:{title:t,content:s},text:t,pages:[t]}),{
   waitForMaintenance:[{page:m.index,task,revision:'r'}],sources:[source,source],publication,
   edits:[{old:t,new:s}],source:{title:t,content:s},text:t,pages:[t]});
 }finally{e.close();}
});
test('history routes retain present permissions, known editor privacy and independent-store isolation',()=>{
 const f=fixture(),{e,a,m,page,publication,task}=f;try{
  const editor=e.editor.launch(m.memoir,{},key()).task!;
  assert.equal(e.store.get(editor)!.data.role,'editor');
  const privateWriter=e.tasks.start(editor,key(),key());prepare(e,privateWriter.token,privateWriter.entry);for(const page of privateWriter.required)prepare(e,privateWriter.token,page);
  e.tasks.scratchpad(privateWriter.token,'PRIVATE_EDITOR_AUDIT_CANARY',key());
  const c=client(e,a.token);c.call('read',{page:m.index});c.call('read',{page});
  // The owner may inspect the background editor's task (#667); an ordinary account may not.
  const contributor=client(e,e.createAccount(m.memoir,'Contributor').token);contributor.call('read',{page:m.index});
  for(const name of ['task_inspect','task_history'])assert.equal(c.call(name,{task:editor}).error,undefined,name);
  assert.equal(c.call('task_inspect',{task:editor}).scratchpad,'PRIVATE_EDITOR_AUDIT_CANARY');
  const privateEvents=c.call('task_history',{task:editor,type:'scratchpad'}).events;assert.equal(privateEvents.length,1);
  const privateEvent=privateEvents[0].seq;assert.match(c.call('task_history_event',{task:editor,event:privateEvent}).text,/PRIVATE_EDITOR_AUDIT_CANARY/);
  for(const name of ['task_inspect','task_history','task_history_event']){
   const args=name==='task_history_event'?{event:privateEvent}:{},denied=contributor.call(name,{task:editor,...args}),missing=contributor.call(name,{task:'task_'+ '0'.repeat(32),...args});
   assert.equal(denied.error,'unavailable');assert.deepEqual(denied,missing);assert.doesNotMatch(JSON.stringify(denied),/PRIVATE_EDITOR_AUDIT_CANARY/);
  }
  const independent=setup(),foreign=client(independent.e,independent.a.token);
  for(const [name,args] of [['page_history',{page:'delivery'}],['passage_history',{page:'delivery',quote:f.quote}],['publication_read',{publication}],['task_inspect',{task}],['task_history',{task}],['task_history_event',{task,event:1}] ] as const)assert.equal(foreign.call(name,args).error,'unavailable');
  const snapshot=c.call('page_history',{page}).revisions[0].revision;
  assert.equal(foreign.call('history_read',{page:'delivery',snapshot}).error,'unavailable');
  assert.equal(c.call('task_history_event',{task,event:1}).error,'unavailable');
  
  assert.equal(foreign.call('history_read',{page:'delivery',snapshot}).error,'unavailable');
  assert.equal(JSON.stringify(c.call('publication_read',{publication})).includes(editor),false);independent.e.close();
 }finally{e.close();}
});
test('retired-page routes retain last-live preparation and explicit historical identity',()=>{
 const f=fixture(),{e,a,m,page,source,quote}=f;try{
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!,w=e.tasks.start(task,key(),key());prepare(e,w.token,w.entry);for(const required of w.required)prepare(e,w.token,required);prepare(e,w.token,page);
  const checks={original:'Compared supplier testimony.',preservation:'Keep the instruction in the index.',connections:'Remove the former child link.'};
  e.tasks.scratchpad(w.token,'Preserve the delivery instruction in the index and retire the old container.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index,page],false,key());
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',`Workshop delivery planning follows the supplier.\n\n${quote}[^1]\n\n[^1]: ${source}`),key());e.prepareEdit(w.token,page);e.retirePage(w.token,page,key());
  e.prepareEdit(w.token,page);const review=e.review(w.token,'Retire delivery container','Keep its instruction and source in the index.',[source],key());
  const v=e.tasks.start(review.reviewers![0],key(),key());prepare(e,v.token,v.entry);const packet=e.reviewStage(v.token);
  function read(version:'old'|'proposed',page:string){let out=e.reviewPage(v.token,version,page);if(out.status==='withheld'){for(const p of out.missing!)read(version,p.id);out=e.reviewPage(v.token,version,page);}assert.ok(['delivered','already_delivered'].includes(out.status));}
  for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);
  e.reviewVerdict(v.token,review.token,true,checks,key());e.tasks.finish(v.token,'success','Preservation checked.',key());e.publish(w.token,review.token,key());e.tasks.inspectResult(w.token,review.reviewers![0]);e.tasks.finish(w.token,'success','Retired with meaning retained.',key());
  const c=client(e,a.token),refused=c.call('read',{page});assert.equal(refused.error,'page_retired');const route=refused.nextRead;
  assert.equal(route.operation,'history_read');historical(c,route.arguments.page,route.arguments.snapshot);
  const history=c.call('page_history',{page,limit:1});assert.equal(history.revisions[0].pageStatus,'retired');assert.ok(history.nextBefore);
  assert.equal(c.call('page_history',{page,before:history.nextBefore,limit:1}).revisions[0].pageStatus,'published');
  const retired=c.call('history_read',{page,snapshot:history.revisions[0].revision});assert.equal(retired.status,'retired');assert.equal(retired.markdown,undefined);
  assert.equal(c.call('passage_history',{page,quote,snapshot:route.arguments.snapshot}).publication,shortHandles(e.store,f.publication));
 }finally{e.close();}
});
