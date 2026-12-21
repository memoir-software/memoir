import {setupUnit} from './native-helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync,writeFileSync,mkdtempSync,unlinkSync,mkdirSync,statSync,statfsSync,existsSync,truncateSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {hostname,tmpdir} from 'node:os';
import {failurePlan} from '../src/failure-state.ts';
import {Engine} from '../src/engine/core.ts';
import {accountMonitor,RECOVERY_MESSAGE} from '../src/account-monitor.ts';
import {storageUsage} from '../src/storage-usage.ts';
import {commandsClient} from './direct-client.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {loadSystem} from '../src/system.ts';
import {setup,prepare,worker,sendReport,runWorker,fixtureScribe} from './helpers.ts';
import {row} from '../src/store.ts';
import {createAssistantMessageEventStream,createModels,type AssistantMessage,type Api,type Model} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import {chatgptSubscriptionConnection} from '../src/chatgpt-connection.ts';
import type {InferenceStream} from '../src/inference-attempt.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {CatalogOffline} from '../src/connection-error.ts';
import {parseRuntimeConfig} from '../src/runtime-config.ts';
import {processingPausedMessage} from '../src/availability.ts';
import {PROVIDER_RECOVERY_MS} from '../src/provider-retry.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';

/** A raw sent batch row, as the monitor reads it. */
const sentBatch=(id:string,memoir:string,actor:string,state:'pending'|'replied',text=id,at?:string)=>
 row('batch',id,memoir,{kind:'report',context:'',items:[{item:1,text,pages:[]}],sources:[],trail:[],sent:'',confirmations:{},...(at?{reply:{text:'Saved.',at,outcome:'success'}}:{})},actor,'',state);
test('stored report and review origins resolve before account filtering on lists, health and detail',()=>{
  const {e,m,a}=setup();
  try{
    const sender=e.createAccount(m.memoir,'Fictional sender'),other=e.createAccount(m.memoir,'Other reader');
    const batch='historical-fixture-'.repeat(100);
    e.store.put(sentBatch(batch,m.memoir,sender.account,'pending','A retained submission'));
    e.store.put(row('task','original',m.memoir,{role:'report',batch},'','','running'));
    e.store.put(row('task','review',m.memoir,{role:'reviewer',assignment:'Private working text'},'','original','fault'));
    e.store.put(row('task','orphan',m.memoir,{role:'report',restrictedIntake:true},'','','running'));
    e.store.put(row('task','orphan-review',m.memoir,{role:'reviewer'},'','orphan','fault'));
    assert.deepEqual(JSON.parse(String(e.store.db.prepare("SELECT refs FROM records WHERE id='original'").get()!.refs)),['/batch']);
    for(const account of [sender,a,other]){
      const visible=account!==other,open=accountMonitor(e,account.token,{view:'open'}) as any;
      assert.deepEqual(open.workers.map((v:any)=>v.id),visible?['review','original']:[]);
      assert.deepEqual(open.processingHealth.problems.map((v:any)=>v.task),visible?['review']:[]);
      for(const id of ['original','review','orphan','orphan-review']){
        if(visible&&['original','review'].includes(id)){
          const result=accountMonitor(e,account.token,{view:'task',id}) as any;
          assert.equal(result.task.title,'Submitted report');
          assert.ok(!Object.hasOwn(result.task,'assignment'));
        }else assert.throws(()=>accountMonitor(e,account.token,{view:'task',id}),{code:'unavailable'});
      }
    }
  }finally{e.close();}
});

test('Finished orders answers rather than creation, with stable pages and cursors limited to visible requests',()=>{
 const {e,m}=setup();try{
  const a=e.createAccount(m.memoir,'Fictional member');
  const put=(id:string,at:string|null,actor=a.account,memoir=m.memoir,state:'pending'|'replied'='replied')=>{
   e.store.put(sentBatch(id,memoir,actor,state,id,at??undefined));
   return Number(e.store.db.prepare('SELECT rowid FROM records WHERE id=?').get(id)!.rowid);
  };
  // Older request, still waiting when the later-created requests are answered.
  put('old-request',null,a.account,m.memoir,'pending');
  const expected:{id:string;at:string;cursor:number}[]=[];
  for(let i=0;i<120;i++){
   // Creation and reply order disagree, including ties spanning page boundaries.
   const at=new Date(Date.UTC(2026,9,16,0,Math.floor((i*37)%120/3))).toISOString();
   expected.push({id:`answer-${i}`,at,cursor:put(`answer-${i}`,at)});
  }
  const foreign=put('other-memoir','2099-01-01T00:00:00.000Z',a.account,m.editor);
  expected.sort((x,y)=>y.at.localeCompare(x.at)||y.cursor-x.cursor);
  const writes=e.store.writes;
  const first=accountMonitor(e,a.token,{view:'done'}) as any;
  assert.deepEqual(first.requests.map((r:any)=>r.id),expected.slice(0,50).map(r=>r.id));
  assert.equal(first.requests[0].answeredAt,expected[0].at);assert.equal(first.requests[0].sentAt,null);
  assert.equal(e.store.writes,writes);
  // Completing a much older request between pages must not move it into the
  // continuation or cause old items to repeat. A fresh first page finds it.
  const recent='2026-10-16T21:14:00.000Z';put('old-request',recent);
  const second=accountMonitor(e,a.token,{view:'done',before:first.next}) as any;
  const third=accountMonitor(e,a.token,{view:'done',before:second.next}) as any;
  assert.deepEqual([...first.requests,...second.requests,...third.requests].map((r:any)=>r.id),expected.map(r=>r.id));
  assert.equal(third.next,null);
  const fresh=accountMonitor(e,a.token,{view:'done'}) as any;
  assert.equal(fresh.requests[0].id,'old-request');assert.equal(fresh.requests[0].answeredAt,recent);
  assert.equal((accountMonitor(e,a.token,{view:'request',id:'old-request'}) as any).request.answeredAt,recent);
  assert.deepEqual((accountMonitor(e,a.token,{view:'done',before:foreign}) as any).requests,[]);
  assert.deepEqual((accountMonitor(e,a.token,{view:'done',before:0}) as any).requests,[]);
 }finally{e.close();}
});

test('the owner sees all submitted reports and members see their own, across both origins and retained formats',()=>{
 const {e,m,a}=setup(),sibling=setup();try{
  const member=e.createAccount(m.memoir,'Fictional Member'),second=e.createAccount(m.memoir,'Second Member');
  const send=(token:string,text:string)=>{
   const session=e.contexts.open(token,'reader');prepare(e,session.token,session.entry);prepare(e,session.token,m.index);
   return sendReport(e,session.token,text).batch;
  };
  const asked=send(member.token,'Fictional member question about opening hours');
  const own=send(a.token,'Fictional owner correction');
  const theirs=send(second.token,'Fictional second member report');
  const memberSession=e.contexts.open(member.token,'reader');prepare(e,memberSession.token,memberSession.entry);prepare(e,memberSession.token,m.index);
  // An unsent item stays private to its author.
  e.unsent.add(memberSession.token,m.memoir,{kind:'report',text:'Fictional unsent member item'},'unsent');
  const elsewhere=sibling.m;
  sibling.e.store.put(sentBatch('foreign-request',elsewhere.memoir,sibling.a.account,'pending','FOREIGN request'));
  e.store.put(sentBatch('editor-memory-request',m.editor,a.account,'pending','PRIVATE editor request'));
  e.store.put(sentBatch('vanished-request',m.memoir,'vanished-account','pending','Fictional request of a removed account'));
  // Internal workers file reports under role accounts; people see what they are.
  for(const role of ['report','editor']){
   e.store.put(row('account',`${role}:${m.memoir}`,m.memoir,{name:role,owner:false}));
   e.store.put(sentBatch(`${role}-report`,m.memoir,`${role}:${m.memoir}`,'pending',`Fictional ${role} report`));
  }
  const sent=[asked,own,theirs,'vanished-request','report-report','editor-report'];
  const names:Record<string,string>={[asked]:'Fictional Member',[own]:'Owner',[theirs]:'Second Member','vanished-request':'Unknown member',
   'report-report':'A Memoir scribe','editor-report':'Memoir\'s editor'};
  for(const [observer,token] of [[a.account,a.token],[member.account,member.token],[second.account,second.token]] as const){
   const open=accountMonitor(e,token,{view:'open'}) as any;
   assert.deepEqual(open.requests.map((r:any)=>r.id).sort(),sent.filter(id=>observer===a.account||observer===e.store.get(id)!.actor).sort());
   for(const r of open.requests)assert.deepEqual(r.submitter,{name:names[r.id],you:e.store.get(r.id)!.actor===observer});
   for(const hidden of ['FOREIGN','PRIVATE','unsent member'])assert.ok(!JSON.stringify(open).includes(hidden),hidden);
   for(const id of ['foreign-request','editor-memory-request'])assert.throws(()=>accountMonitor(e,token,{view:'request',id}),/unavailable/);
  }
  for(const id of [own,theirs,'editor-report','report-report'])
   assert.throws(()=>accountMonitor(e,member.token,{view:'request',id}),/unavailable/);
  for(const id of sent){
   const detail=(accountMonitor(e,a.token,{view:'request',id}) as any).request;
   assert.equal(detail.items[0].text,e.store.get(id)!.data.items[0].text);
  }
  const w=worker(e,m.memoir,asked,'report');
  e.store.event(m.memoir,w.task,'memoir',w.task,'model_message',{content:[{type:'text',text:'SECRET DRAFT'}]},e.now());
  const message=e.store.get(asked)!;message.state='replied';message.data.reply={text:'Fictional reply to the member.',at:e.now()};e.store.put(message);
  for(const token of [a.token,member.token]){
   const detail=(accountMonitor(e,token,{view:'request',id:asked}) as any).request;
   assert.equal(detail.items[0].text,message.data.items[0].text);
   assert.equal(detail.reply.text,message.data.reply.text);
   const timeline=(accountMonitor(e,token,{view:'events',id:w.task,raw:true}) as any);
   assert.ok(timeline.events.some((e:any)=>e.type==='task_launched'));
   const start=timeline.events.find((e:any)=>e.type==='session_started');
   assert.ok(start);assert.deepEqual(Object.keys(start).sort(),['at','seq','type']);
   const detailEvent=(accountMonitor(e,token,{view:'event',id:w.task,event:start.seq,raw:true}) as any).event;
   assert.deepEqual(JSON.parse(detailEvent.text),{action:'session_started',at:start.at});
   assert.ok(!JSON.stringify([detailEvent,timeline]).includes(w.session));
   assert.ok(!JSON.stringify(timeline).includes('SECRET DRAFT'));
  }
  assert.deepEqual((accountMonitor(e,second.token,{view:'done'}) as any).requests,[]);
  assert.throws(()=>accountMonitor(e,second.token,{view:'request',id:asked}),/unavailable/);
  for(const view of ['task','events','event'] as const)
   assert.throws(()=>accountMonitor(e,second.token,{view,id:w.task,event:1}),/unavailable/);
  assert.ok(!(accountMonitor(e,second.token,{view:'open'}) as any).workers.some((t:any)=>t.id===w.task));
  // Pages keep answer ordering and cursors across accounts.
  const expected:string[]=[];
  for(let i=0;i<70;i++){
   const id=`answer-${i}`,at=new Date(Date.UTC(2026,9,17,0,(i*37)%70)).toISOString();
   e.store.put(sentBatch(id,m.memoir,i%2?member.account:a.account,'replied',id,at));
   expected.push(id);
  }
  const answered=(id:string)=>e.store.get(id)!.data.reply.at as string;
  const first=accountMonitor(e,a.token,{view:'done'}) as any,next=accountMonitor(e,a.token,{view:'done',before:first.next}) as any;
  const all=[...first.requests,...next.requests].map((r:any)=>r.id);
  assert.equal(first.requests.length,50);assert.equal(next.next,null);
  assert.deepEqual([...all].sort(),[...expected,asked].sort());
  for(let i=1;i<all.length;i++)assert.ok(answered(all[i-1])>=answered(all[i]));
 }finally{e.close();sibling.e.close();}
});

test('human monitor follows own draft, queued, running, paused and replied request without effects',()=>{
 const {e,m,a,s}=setup();try{
  prepare(e,s.token,m.index);
  const read=()=>accountMonitor(e,a.token,{view:'open'}) as any;
  e.unsent.add(s.token,m.memoir,{kind:'report',text:'Fictional wrong opening hours'},'item');
  assert.equal(read().requests.length,0);
  const r={request:e.unsent.send(s.token,m.memoir,'send').batches[0].batch};
  const sentAt=e.store.get(r.request)!.data.sent;
  assert.equal(read().requests[0].sentAt,sentAt);
  assert.equal(read().requests[0].status,'queued');assert.equal(read().requests[0].id,r.request);
  const w=worker(e,m.memoir,r.request,'report');
  assert.equal(read().requests[0].status,'processing');
  const task=e.store.get(w.task)!;task.data.processingPause={run:'fixture',next:'administrator_review'};e.store.put(task);
  assert.equal(read().requests[0].status,'paused');
  delete task.data.processingPause;task.state='failed';e.store.put(task);
  assert.equal(read().requests[0].status,'needs_attention');
  const message=e.store.get(r.request)!;message.state='replied';message.data.reply={text:'Corrected.',at:e.now()};e.store.put(message);
  assert.equal(read().requests.length,0);
  assert.equal((accountMonitor(e,a.token,{view:'done'}) as any).requests[0].status,'completed');
  assert.equal((accountMonitor(e,a.token,{view:'done'}) as any).requests[0].sentAt,sentAt);
  assert.equal((accountMonitor(e,a.token,{view:'request',id:r.request}) as any).request.sentAt,sentAt);
  const before=e.store.writes,sessions=e.store.list('session').length,credits=e.store.db.prepare('SELECT count(*) n FROM credits').get()!.n;
  for(let i=0;i<5;i++)read();
  assert.equal(e.store.writes,before);assert.equal(e.store.list('session').length,sessions);
  assert.equal(e.store.db.prepare('SELECT count(*) n FROM credits').get()!.n,credits);
 }finally{e.close();}
});

test('request privacy, public scribe audience, forbidden private tasks and bounded complete event paging',()=>{
 const {e,m,a,s}=setup(),sibling=setup();try{
  const other=e.createAccount(m.memoir,'Other person');
  prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'report',text:'Private held request'},'item');
  const unsent=accountMonitor(e,other.token,{view:'open'}) as any;
  assert.equal(unsent.requests.length,0);assert.ok(!JSON.stringify(unsent).includes('Private held request'));
  assert.throws(()=>accountMonitor(e,other.token,{view:'request',id:`unsent:${s.session}:${m.memoir}`}));
  const w=worker(e,m.memoir);const text='Unabridged evidence '.repeat(2400);
  e.store.event(m.memoir,w.task,'memoir',w.task,'fixture_content',{text},e.now());
  const ev=accountMonitor(e,other.token,{view:'events',id:w.task}) as any;
  const seq=ev.events[0].seq;let body='',offset=0;
  do {const part=(accountMonitor(e,other.token,{view:'event',id:w.task,event:seq,offset}) as any).event;body+=part.text;offset=part.nextOffset;}while(offset!==null);
  assert.equal(JSON.parse(body).text,text);
  for(const role of ['editor','external']){
   e.store.put(row('task',role,m.memoir,{role,assignment:'Private'},a.account));
   assert.throws(()=>accountMonitor(e,a.token,{view:'events',id:role}));
  }
  const foreign=worker(sibling.e,sibling.m.memoir);
  assert.throws(()=>accountMonitor(e,a.token,{view:'task',id:foreign.task}));
  for(let i=0;i<120;i++)e.store.event(m.memoir,w.task,'memoir',w.task,'fixture',{i},e.now());
  const first=accountMonitor(e,a.token,{view:'events',id:w.task}) as any;
  const second=accountMonitor(e,a.token,{view:'events',id:w.task,before:first.next}) as any;
  assert.equal(first.events.length,50);assert.equal(second.events.length,50);assert.ok(second.events[0].seq<first.events.at(-1).seq);
 }finally{e.close();sibling.e.close();}
});

test('the stateless authenticated monitor command over /v1/commands works without accumulating connections or AI readers',async()=>{
 const {e,m,dir,a}=setupUnit(undefined,{systemPages:loadSystem()});const server=createMemoryService(e);server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,ui=commandsClient(endpoint,a.token);
  const observe=async()=>{const r=await ui.command('monitor',{view:'open'});assert.equal(r.isError,false,JSON.stringify(r.json));return r.json;};
  await ui.contract();const before=e.store.writes;
  for(let i=0;i<3;i++)assert.equal((await observe()).format,'memoir-monitor-1');
  assert.equal(e.store.writes,before);
  // The reader checks the processor in its own instance directory when asked.
  assert.equal((await observe()).processingHealth.processor,'stopped');
  writeFileSync(join(dir,'processing-owner.json'),JSON.stringify({token:'fixture',pid:process.pid,host:hostname(),operation:'processing',started:new Date().toISOString()}),{mode:0o600});
  assert.equal((await observe()).processingHealth.processor,'running');
  const bad=await commandsClient(endpoint,'invalid').post({operation:'contract'});
  assert.equal(bad.status,401);
 }finally{await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});e.close();}
});

 test('polling explicitly uses unfinished index despite retained closed history',()=>{
 const {e,m,a}=setup();try{
  for(let i=0;i<2000;i++){const t=row('task',`closed-${i}`,m.memoir,{role:'report',assignment:'Closed fixture'});t.state='finished';e.store.put(t);}
  const w=worker(e,m.memoir);
  const source=readFileSync(new URL('../src/account-monitor.ts',import.meta.url),'utf8');
  const sql=source.match(/SELECT t\.\* FROM records AS t INDEXED BY records_unfinished_tasks[^`]+/)![0].replace('${audience}','');
  const plan=e.store.db.prepare('EXPLAIN QUERY PLAN '+sql).all(m.memoir);
  assert.ok(plan.some(p=>String(p.detail).includes('records_unfinished_tasks')));
  assert.deepEqual((accountMonitor(e,a.token,{view:'open'}) as any).workers.map((t:any)=>t.id),[w.task]);
  const task=e.store.get(w.task)!;task.data.assignment='Full assignment '.repeat(100);task.data.completion='Full recorded result';e.store.put(task);
  const detail=accountMonitor(e,a.token,{view:'events',id:w.task}) as any;
  assert.equal(detail.task.assignment,task.data.assignment);assert.equal(detail.task.completion,task.data.completion);
 }finally{e.close();}
});

test('processor liveness is read from the ownership file on demand and never names the PID',()=>{
 const {e,a}=setup(),dir=mkdtempSync(join(tmpdir(),'monitor-owner-')),path=join(dir,'processing-owner.json');try{
  const read=()=>(accountMonitor(e,a.token,{view:'open'},dir) as any).processingHealth;
  const owner=(fields:object)=>writeFileSync(path,JSON.stringify({token:'fixture',pid:process.pid,host:hostname(),operation:'processing',started:new Date().toISOString(),...fields}),{mode:0o600});
  assert.equal(read().processor,'stopped');assert.equal(read().processorStarted,undefined);
  // A stopped processor is said plainly, before the recorded conditions (#512).
  assert.match(read().message,/^The processor is not running on this server/);assert.equal(read().state,'no_recorded_problem');
  owner({started:'2026-01-01T00:00:00.000Z'});
  // Started before this boot: the PID may since belong to another process.
  assert.equal(read().processor,'stopped');
  const started=new Date().toISOString();owner({started});
  assert.deepEqual([read().processor,read().processorStarted],['running',started]);
  assert.equal(read().message,'No processing problem is recorded for visible work.');
  assert.ok(!JSON.stringify(accountMonitor(e,a.token,{view:'done'},dir)).includes(String(process.pid)));
  owner({pid:2147483647});assert.equal(read().processor,'stopped');
  owner({operation:'teaching-update'});assert.equal(read().processor,'stopped');
  owner({host:'fictional-elsewhere'});assert.equal(read().processor,'unobserved');
  writeFileSync(path,'partial');assert.equal(read().processor,'unobserved');
  unlinkSync(path);assert.equal(read().processor,'stopped');
  assert.equal((accountMonitor(e,a.token,{view:'open'}) as any).processingHealth.processor,'unobserved');
 }finally{e.close();}
});

test('health surfaces older paused work beyond recent cards without exposing another memoir',()=>{
 const {e,m,a}=setup(),sibling=setup();try{
  const w=worker(e,m.memoir),t=e.store.get(w.task)!;
  t.data.processingPause={next:'administrator_review',run:'fictional-held'};e.store.put(t);
  for(let i=0;i<60;i++)e.store.put(row('task',`recent-${i}`,m.memoir,{role:'report',assignment:'Healthy recent fixture'},a.account,'','pending'));
  const elsewhere=sibling.m;
  sibling.e.store.put(row('task','secret-task',elsewhere.memoir,{role:'report',assignment:'SECRET',processingPause:{next:'administrator_review'}},'','','running'));
  const result=accountMonitor(e,a.token,{view:'open'}) as any;
  assert.equal(result.workers.some((r:any)=>r.id===w.task),false);
  assert.equal(result.processingHealth.state,'attention_required');
  assert.deepEqual(result.processingHealth.problems,[{task:w.task,state:'attention_required'}]);
  assert.equal(result.processingHealth.processor,'unobserved');assert.equal(result.processingHealth.truncated,false);
  assert.ok(!JSON.stringify(result).includes('SECRET'));assert.ok(!JSON.stringify(result).includes('secret-task'));
 }finally{e.close();sibling.e.close();}
});

test('only the memoir owner sees safe private-care aggregate and no private task identifiers or contents',()=>{
 const {e,m,a}=setup(),sibling=setup();try{
  const contributor=e.createAccount(m.memoir,'Contributor'),other=sibling.m;
  e.store.put(row('task','PRIVATE-editor-id',m.memoir,{role:'editor',assignment:'PRIVATE-editor-content',processingPause:{next:'administrator_review'}},'','','running'));
  e.store.put(row('task','PRIVATE-support-id',m.editor,{role:'report',assignment:'PRIVATE-support-content',processingPause:{next:'automatic_retry',nextRetryAt:'2099-01-01T00:01:00.000Z',attempt:4}},'','','running'));
  // A retry whose time has passed only waits for a slot: no problem.
  e.store.put(row('task','PRIVATE-due-id',m.editor,{role:'report',processingPause:{next:'automatic_retry',nextRetryAt:'2026-01-01T00:00:30.000Z',attempt:1}},'','','running'));
  sibling.e.store.put(row('task','OTHER-private-id',other.editor,{role:'report',processingPause:{next:'automatic_retry',nextRetryAt:'2026-02-01T00:00:00.000Z'}},'','','running'));
  const owner=accountMonitor(e,a.token,{view:'open'}) as any;
  assert.equal(owner.processingHealth.state,'attention_required');
  assert.deepEqual(owner.processingHealth.problems,[{scope:'private_processing',state:'attention_required'}]);
  assert.ok(!JSON.stringify(owner).includes('PRIVATE'));assert.ok(!JSON.stringify(owner).includes('OTHER'));assert.ok(!JSON.stringify(owner).includes('2026-02-01'));
  const member=accountMonitor(e,contributor.token,{view:'open'}) as any;
  assert.equal(member.processingHealth.state,'no_recorded_problem');assert.deepEqual(member.processingHealth.problems,[]);
 }finally{e.close();sibling.e.close();}
});

test('completed request does not inherit a later shared provider delay',()=>{
 const {e,m,a,s}=setup();try{
  prepare(e,s.token,m.index);const request=sendReport(e,s.token,'Fictional old report').batch;
  const w=worker(e,m.memoir,request,'report');
  const task=e.store.get(w.task)!;task.state='finished';e.store.put(task);
  const message=e.store.get(request)!;message.state='replied';message.data.reply={text:'Previously handled',at:e.now()};e.store.put(message);
  e.resources.put(row('resource','simulation','',{available:true,providerRetry:{attempt:1,nextRetryAt:'2026-01-01T00:00:30.000Z'}}));
  const done=accountMonitor(e,a.token,{view:'done'}) as any;
  assert.equal(done.requests[0].task.processing,null);assert.equal(done.processingHealth.state,'no_recorded_problem');
 }finally{e.close();}
});

test('explicit resource pause overrides retained retry in public and owner-private health',()=>{
 const {e,m,a}=setup();try{
  const w=worker(e,m.memoir);
  // A retry record still under way, as a recovery leaves it: the switch, not the record, is what is shown.
  const at=new Date().toISOString(),nextRetryAt=new Date(Date.now()+60000).toISOString();
  e.resources.put(row('resource','simulation','',{available:false,providerRetry:{attempt:2,at,startedAt:at,nextRetryAt}}));
  e.store.put(row('task','private-editor',m.memoir,{role:'editor',resource:'simulation',processingPause:{next:'automatic_retry',nextRetryAt}},'','','running'));
  const result=accountMonitor(e,a.token,{view:'open'}) as any;
  assert.equal(result.processingHealth.state,'resource_paused');
  assert.deepEqual(result.processingHealth.problems,[{task:w.task,state:'resource_paused'},{scope:'private_processing',state:'resource_paused'}]);
  assert.ok(!('recovery' in result.processingHealth));
 }finally{e.close();}
});

test('terminal unanswered requests remain visible without claiming an active administrator hold',()=>{
 const {e,m,a,s}=setup();try{
  prepare(e,s.token,m.index);const request=sendReport(e,s.token,'Fictional old report').batch;
  const w=worker(e,m.memoir,request,'report');
  const task=e.store.get(w.task)!;task.state='failed';task.data.activeSession=null;e.store.put(task);
  const read=()=>accountMonitor(e,a.token,{view:'open'}) as any;
  const writes=e.store.writes;
  assert.equal(read().requests[0].status,'needs_attention');
  assert.deepEqual(read().processingHealth.problems,[{task:w.task,state:'attention_required',reason:'task_failed'}]);
  assert.match(read().processingHealth.message,/will not retry/);assert.doesNotMatch(read().processingHealth.message,/administrator/);
  assert.equal(e.store.writes,writes);
  // A current hold takes precedence over historical request follow-up.
  const live=worker(e,m.memoir),held=e.store.get(live.task)!;held.data.processingPause={next:'administrator_review'};e.store.put(held);
  assert.match(read().processingHealth.message,/administrator/);
  held.state='finished';e.store.put(held);
  task.state='stopped';e.store.put(task);
  assert.equal(read().processingHealth.problems[0].reason,'task_stopped');
  // A retained old failure is not a current problem once its original is answered.
  const message=e.store.get(request)!;message.state='replied';message.data.reply={text:'Handled separately; no replay.',at:e.now()};e.store.put(message);
  assert.equal(read().processingHealth.state,'no_recorded_problem');
  assert.equal((accountMonitor(e,a.token,{view:'done'}) as any).processingHealth.state,'no_recorded_problem');
 }finally{e.close();}
});

test('another account\'s failed request shows on its card without raising this account\'s health',()=>{
 const {e,m,a}=setup();try{
  const member=e.createAccount(m.memoir,'Fictional Member'),second=e.createAccount(m.memoir,'Second Member');
  const fail=(token:string,text:string)=>{
   const session=e.contexts.open(token,'reader');prepare(e,session.token,session.entry);prepare(e,session.token,m.index);
   const request=sendReport(e,session.token,text).batch;
   
   const w=worker(e,m.memoir,request,'report'),task=e.store.get(w.task)!;task.state='failed';task.data.activeSession=null;e.store.put(task);
   return {request,task:w.task};
  };
  const theirs=fail(member.token,'Fictional member report');
  // Many newer sent requests from others do not hide this account's own failure either.
  for(let i=0;i<60;i++)e.store.put(sentBatch(`newer-${i}`,m.memoir,second.account,'pending','Fictional newer request'));
  const health=(token:string,view:'open'|'done'='open')=>(accountMonitor(e,token,{view}) as any).processingHealth;
  const owner=accountMonitor(e,a.token,{view:'open',before:Number(e.store.db.prepare('SELECT rowid FROM records WHERE id=?').get('newer-0')!.rowid)}) as any;
  assert.equal(owner.requests.find((r:any)=>r.id===theirs.request).status,'needs_attention');
  assert.deepEqual([health(a.token).state,health(a.token).problems,health(a.token,'done').state],['no_recorded_problem',[],'no_recorded_problem']);
  assert.deepEqual(health(member.token).problems,[{task:theirs.task,state:'attention_required',reason:'task_failed'}]);
  const own=fail(a.token,'Fictional owner report');
  for(let i=0;i<60;i++)e.store.put(sentBatch(`later-${i}`,m.memoir,second.account,'pending','Fictional later request'));
  assert.deepEqual(health(a.token).problems,[{task:own.task,state:'attention_required',reason:'task_failed'}]);
  assert.ok(!(accountMonitor(e,a.token,{view:'open'}) as any).requests.some((r:any)=>r.id===own.request));
 }finally{e.close();}
});

test('a final failure answer never hides an unresolved processing incident',()=>{
 const {e,m,a,s}=setup();try{
  prepare(e,s.token,m.index);const request=sendReport(e,s.token,'Fictional incident').batch;
  const w=worker(e,m.memoir,request,'report');
  e.tasks.alarm(w.task,'Private cause');const plan=failurePlan(e.store.db,w.task);
  e.tasks.settleFailure(w.task,plan.review,{processesStopped:true,effectsReviewed:true,reason:'Failure effects reviewed.'},'settle');
  const result=accountMonitor(e,a.token,{view:'open'}) as any;
  assert.equal(result.requests.length,0);assert.equal(result.processingHealth.state,'attention_required');
  assert.deepEqual(result.processingHealth.problems,[{scope:'memoir',state:'attention_required'}]);
  assert.match(result.processingHealth.message,/administrator/);assert.equal(result.processingHealth.processor,'unobserved');
 }finally{e.close();}
});

test('owners see storage figures on open and done; members see none',()=>{
 const {e,m,a,dir,path}=setup();try{
  const member=e.createAccount(m.memoir,'Fictional member');
  // Two retained server copies with their checksums, as the deploy keeps them: the older compressed.
  mkdirSync(join(dir,'backups'));
  writeFileSync(join(dir,'backups','2026-10-20T00-00-00-000Z.sqlite.zst'),Buffer.alloc(1000));
  writeFileSync(join(dir,'backups','2026-10-21T00-00-00-000Z.sqlite'),Buffer.alloc(3000));
  writeFileSync(join(dir,'backups','2026-10-21T00-00-00-000Z.sqlite.sha256'),'fixture\n');
  const writes=e.store.writes;
  for(const view of ['open','done'] as const){
   const storage=(accountMonitor(e,a.token,{view},dir) as any).storage,disk=statfsSync(dir);
   const files=statSync(path).size+(existsSync(path+'-wal')?statSync(path+'-wal').size:0);
   assert.deepEqual(storage.database,{bytes:files});
   assert.deepEqual(storage.backups,{bytes:4000,files:2});
   assert.equal(storage.disk.totalBytes,disk.blocks*disk.bsize);
   assert.ok(storage.disk.usedFraction>=0&&storage.disk.usedFraction<=1);
   assert.deepEqual(storage.reasons,storage.disk.usedFraction>0.7?['disk_full']:[]);
   assert.equal(storage.state,storage.reasons.length?'warning':'ok');
   assert.equal((accountMonitor(e,member.token,{view},dir) as any).storage,undefined);
  }
  // Without its instance directory the reader does not measure storage.
  assert.equal((accountMonitor(e,a.token,{view:'open'}) as any).storage.state,'unobserved');
  assert.equal(e.store.writes,writes);
 }finally{e.close();}
});

test('storage warns above the database threshold and tolerates a missing backup directory',()=>{
 const dir=mkdtempSync(join(tmpdir(),'monitor-storage-')),database=join(dir,'instance.sqlite');
 // A sparse fictional file: its reported size, not its disk use, is measured.
 writeFileSync(database,'');truncateSync(database,11e9);writeFileSync(database+'-wal',Buffer.alloc(10));
 const storage=storageUsage(database,dir);
 assert.deepEqual(storage.database,{bytes:11e9+10});
 assert.equal(storage.backups,null);
 assert.equal(storage.state,'warning');
 assert.ok(storage.reasons!.includes('database_large'));
 assert.deepEqual(storageUsage(join(dir,'absent.sqlite'),dir).database,null);
 rmSync(dir,{recursive:true,force:true});
});

// A recovery that lasts is reported to people in `processingHealth.recovery`
// (docs/provider-recovery.md, "Human monitor contract"; decided
// on November 30, 2026), beside a state and problems that stay exactly
// what they were before the field existed. These cases drive real failures
// through the subscription adapter over a scripted fetch, on one mocked clock
// for the engine and the monitor.
const recoveryModels=createModels();recoveryModels.setProvider(openaiProvider());
const recoveryModel=recoveryModels.getModel('openai','gpt-5.5')!;
const recoveryOptions={model:recoveryModel,thinkingLevel:'medium' as const,maxCalls:20,contextCeiling:32000,charge:(m:AssistantMessage)=>['error','aborted'].includes(m.stopReason)?null:1};
async function scriptedProvider(fetch:typeof globalThis.fetch):Promise<InferenceStream> {
 const inference=await chatgptSubscriptionConnection('/not-a-credential-path',{models:recoveryModels,accessToken:async()=>'sk-fictional-token',listModels:async()=>[{slug:recoveryModel.id,name:recoveryModel.name}]}).resolve(recoveryModel.id);
 return (model,context,options,observe)=>inference.stream(model,context,{...options,fetch},observe);
}
/** A request the provider never answers, with a network error on no list. */
const unanswered=async():Promise<Response>=>{throw new TypeError('fetch failed',{cause:{code:'EPIPE'}});};
/** One completed Responses tool call, as the provider streams it. */
function answeredRead(n:number){
 const item={type:'function_call',id:`fc_${n}`,call_id:`call_${n}`,name:'read',arguments:JSON.stringify({page:'sys_index'})};
 return new Response([{type:'response.created',response:{id:`resp_${n}`}},{type:'response.output_item.added',output_index:0,item:{...item,arguments:''}},
  {type:'response.function_call_arguments.delta',output_index:0,delta:item.arguments},{type:'response.output_item.done',output_index:0,item},
  {type:'response.completed',response:{id:`resp_${n}`,status:'completed',output:[item],usage:{input_tokens:2000,output_tokens:100,total_tokens:2100}}}]
  .map(data=>`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`).join(''),{headers:{'content-type':'text/event-stream'}});
}
const recoveryStart='2026-01-01T00:00:00.000Z';
const plainMessage='No processing problem is recorded for visible work.';
/** What a client written before the field sees: nothing recorded, as on main. */
const unchanged=(health:any)=>{assert.equal(health.state,'no_recorded_problem');assert.deepEqual(health.problems,[]);};

test('a recovery is reported from its second consecutive failure with its start, attempt and next retry time, and a successful request clears it',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse(recoveryStart)});
 const {e,m,a,s}=setup();try{
  prepare(e,s.token,m.index);
  const request=sendReport(e,s.token,'Fictional report sent during an outage.').batch,task=e.tasks.launchBatch(request,'launch').task;
  let answer=false,calls=0;
  const stream=await scriptedProvider(async()=>{calls++;if(!answer)return unanswered();e.pauseProcessing();return answeredRead(calls);});
  const view=(name:'open'|'done'='open')=>accountMonitor(e,a.token,{view:name}) as any;
  const quiet=()=>{for(const name of ['open','done'] as const){
   const health=view(name).processingHealth;
   unchanged(health);assert.equal(health.message,plainMessage);assert.ok(!('recovery' in health));
  }};
  quiet();
  // The first failure and its first retry, thirty seconds later, stay quiet.
  const run=(await runWorker(e,task,{...recoveryOptions,stream})).run;
  assert.equal(e.store.get(run)!.data.providerBackoff.attempt,1);quiet();
  const card=view().requests[0],started=e.batches.wait(s.token,request).updates;
  assert.equal(started?.length,1);assert.match(started![0],/a scribe started/);
  assert.equal(card.status,'processing');assert.equal(card.task.processing,null);assert.equal(card.task.paused,false);
  t.mock.timers.tick(30000);quiet();
  // The first retry failed too: one aggregate field, with no task in it. State
  // and problems are those of a memoir with nothing recorded.
  await runWorker(e,task,{...recoveryOptions,stream,resumeRun:run});
  for(const name of ['open','done'] as const){
   const health=view(name).processingHealth;
   unchanged(health);
   assert.deepEqual(health.recovery,{since:recoveryStart,attempt:2,nextRetryAt:'2026-01-01T00:01:30.000Z'});
   // No time in the sentence: a client renders `since` in its own time zone.
   assert.equal(health.message,RECOVERY_MESSAGE);
   assert.equal(RECOVERY_MESSAGE,"Memoir is retrying the AI service automatically. Check your connection if the delay continues.");
   assert.ok(!JSON.stringify(health).includes(task)&&!JSON.stringify(health).includes(run)&&!JSON.stringify(health).includes('EPIPE'));
  }
  // A stopped processor retries nothing: its plain statement stands, and the field is still there.
  const stopped=(accountMonitor(e,a.token,{view:'open'},mkdtempSync(join(tmpdir(),'monitor-recovery-'))) as any).processingHealth;
  assert.equal(stopped.processor,'stopped');assert.deepEqual(stopped.recovery,view().processingHealth.recovery);
  assert.equal(stopped.message,'The processor is not running on this server: nothing is processed until an administrator starts it. '+plainMessage);
  // The request card, which a batch's wait reports too, is unchanged: ordinary pending work.
  assert.deepEqual(e.batches.wait(s.token,request).updates,started);
  assert.deepEqual(view().requests[0],card);assert.equal(view().availability,undefined);
  // The retry time has passed and the retry is not yet made: shown without a time.
  t.mock.timers.tick(60000);
  assert.deepEqual(view().processingHealth.recovery,{since:recoveryStart,attempt:2});
  assert.equal(view().processingHealth.message,RECOVERY_MESSAGE);
  await runWorker(e,task,{...recoveryOptions,stream,resumeRun:run});
  assert.deepEqual(view().processingHealth.recovery,{since:recoveryStart,attempt:3,nextRetryAt:'2026-01-01T00:03:30.000Z'});unchanged(view().processingHealth);
  // Reading the monitor has no effect.
  const before=e.store.writes;for(let i=0;i<3;i++){view();view('done');}assert.equal(e.store.writes,before);
  // A request succeeds: the field clears by itself.
  t.mock.timers.tick(120000);answer=true;
  await runWorker(e,task,{...recoveryOptions,stream,resumeRun:run});
  assert.deepEqual(e.batches.wait(s.token,request).updates,[...started!,'2026-01-01 00:03 UTC: processing paused.']);
  assert.equal(calls,4);assert.equal(e.store.get(run)!.data.providerBackoff,undefined);assert.equal(e.store.get(task)!.data.processingPause,undefined);
  quiet();
 }finally{e.close();}
});

// Raw fictional retry clocks isolate the read-only projection from scheduling.
// All times are relative to this monitor refresh.
test('the monitor combines waits on the same task before comparing independent retries',t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse(recoveryStart)});
 const {e,m,a}=setup();try{
  const at=(seconds:number)=>new Date(Date.now()+seconds*1000).toISOString();
  const retry=(start:number,attempt:number,end:number)=>({startedAt:at(start),at:at(-1),attempt,nextRetryAt:at(end)});
  const task=(id:string,resource:string)=>e.store.put(row('task',id,m.memoir,{role:'report',resource},'','','running'));
  const run=(id:string,providerBackoff:ReturnType<typeof retry>)=>e.store.put(row('runner','run-'+id,m.memoir,{providerBackoff},'',id,'paused'));
  const shared=(id:string,providerRetry:ReturnType<typeof retry>)=>e.resources.put(row('resource',id,'',{available:true,providerRetry}));
  const check=(expected:unknown)=>{
   const writes=e.store.writes;
   for(const view of ['open','done'] as const){
    const health=(accountMonitor(e,a.token,{view}) as any).processingHealth;
    unchanged(health);assert.deepEqual(health.recovery,expected);
   }
   assert.equal(e.store.writes,writes);
  };
  task('older','simulation');task('fresh','simulation');
  run('older',retry(-121,3,119));run('fresh',retry(-31,2,60));
  shared('simulation',retry(-121,3,119));
  const summary={since:at(-121),attempt:3};
  check({...summary,nextRetryAt:at(119)});
  // An independent retry can happen sooner. No resource record is needed.
  task('other','other-resource');run('other',retry(-91,2,75));
  check({...summary,nextRetryAt:at(75)});
  // An earlier shared deadline alone cannot release this later runner.
  shared('other-resource',retry(-101,2,59));
  check({...summary,nextRetryAt:at(75)});
  // An unfinished task without a runner can use that same shared retry.
  task('catalog','other-resource');
  check({...summary,nextRetryAt:at(59)});
 }finally{e.close();}
});

test('a quiet wait can block a visible retry without disclosing the quiet deadline or extending the visible record',t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse(recoveryStart)});
 const {e,m,a}=setup();try{
  const at=(seconds:number)=>new Date(Date.parse(recoveryStart)+seconds*1000).toISOString();
  e.store.put(row('task','work',m.memoir,{role:'report',resource:'simulation'},'','','running'));
  e.store.put(row('runner','run',m.memoir,{providerBackoff:{attempt:2,at:at(-50),startedAt:at(-80),nextRetryAt:at(10)}},'','work','paused'));
  e.resources.put(row('resource','simulation','',{available:true,providerRetry:{attempt:1,at:at(0),nextRetryAt:at(30)}}));
  const read=()=>(accountMonitor(e,a.token,{view:'open'}) as any).processingHealth.recovery;
  assert.deepEqual(read(),{since:at(-80),attempt:2});
  t.mock.timers.tick(610000);
  assert.equal(read(),undefined);
 }finally{e.close();}
});

test('a paused memoir shows its pause and no recovery, and an exhausted recovery is replaced by the pause',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse(recoveryStart)});
 const stream=await scriptedProvider(unanswered);
 const paused=(health:any)=>{
  assert.equal(health.state,'attention_required');assert.ok(!('recovery' in health));
  assert.ok(health.problems.some((p:any)=>p.scope==='memoir'&&p.state==='attention_required'));
  assert.equal(health.message,processingPausedMessage);
 };
 // Another cause pauses the memoir while a recovery is under way.
 {const {e,m,a}=setup();try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional work during an outage.'},'launch').task;
  const run=(await runWorker(e,task,{...recoveryOptions,stream})).run;
  t.mock.timers.tick(30000);await runWorker(e,task,{...recoveryOptions,stream,resumeRun:run});
  const health=()=>(accountMonitor(e,a.token,{view:'open'}) as any).processingHealth;
  assert.equal(health().recovery.attempt,2);unchanged(health());
  e.tasks.alarm(worker(e,m.memoir).task,'Fictional private cause');
  assert.equal((accountMonitor(e,a.token,{view:'open'}) as any).availability.state,'processing_paused');
  // The run's retry record is still live; the pause is what people are told.
  assert.equal(e.store.get(run)!.data.providerBackoff.attempt,2);paused(health());
  paused((accountMonitor(e,a.token,{view:'done'}) as any).processingHealth);
 }finally{e.close();}}
 // The same outage lasting the whole window.
 t.mock.timers.setTime(Date.parse(recoveryStart));
 {const {e,m,a}=setup();try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional work during a long outage.'},'launch').task;
  const health=()=>(accountMonitor(e,a.token,{view:'open'}) as any).processingHealth;
  const run=(await runWorker(e,task,{...recoveryOptions,stream})).run;let attempts=1;
  for(let retry=e.store.get(run)!.data.providerRetry;retry;retry=e.store.get(run)!.data.providerRetry){
   assert.equal(retry.attempt,attempts);
   // Reported at every step from the second failure, always from the first failure's time.
   unchanged(health());assert.deepEqual(health().recovery,attempts<2?undefined:{since:recoveryStart,attempt:attempts,nextRetryAt:retry.nextRetryAt});
   // The last retry is scheduled at the end of the window and is still reported while it is in flight there.
   if(Date.parse(retry.nextRetryAt)-Date.parse(recoveryStart)===PROVIDER_RECOVERY_MS){
    t.mock.timers.tick(Date.parse(retry.nextRetryAt)-Date.now());assert.deepEqual(health().recovery,{since:recoveryStart,attempt:attempts});
   }
   assert.ok(attempts<20);
   t.mock.timers.tick(Date.parse(retry.nextRetryAt)-Date.now());
   await runWorker(e,task,{...recoveryOptions,stream,resumeRun:run});attempts++;
  }
  assert.equal(attempts,10);assert.equal(Date.now()-Date.parse(recoveryStart),PROVIDER_RECOVERY_MS);
  assert.equal(e.store.get(run)!.data.inferenceFailure.recoveryExhausted,true);
  paused(health());
  assert.deepEqual(health().problems,[{task,state:'attention_required'},{scope:'memoir',state:'attention_required'}]);
  assert.equal((accountMonitor(e,a.token,{view:'open'}) as any).availability.state,'processing_paused');
 }finally{e.close();}}
});

test('work that is not being retried reports no recovery: a report held for review, and a resource switched off',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse(recoveryStart)});
 const entry={since:recoveryStart,attempt:2};
 // Two unanswered requests, then an answer Memoir does not understand: the
 // report is held for an administrator and its run keeps the retry record.
 {const {e,m,a,s}=setup();try{
  prepare(e,s.token,m.index);
  const task=e.tasks.launchBatch(sendReport(e,s.token,'Fictional report held after an outage.').batch,'launch').task;let calls=0;
  const stream=await scriptedProvider(async()=>++calls<3?unanswered():
   new Response(`event: error\ndata: ${JSON.stringify({type:'error',message:'Unclassified upstream response',code:null})}\n\n`,{headers:{'content-type':'text/event-stream'}}));
  const health=()=>(accountMonitor(e,a.token,{view:'open'}) as any).processingHealth;
  const run=(await runWorker(e,task,{...recoveryOptions,stream})).run;
  t.mock.timers.tick(30000);await runWorker(e,task,{...recoveryOptions,stream,resumeRun:run});
  assert.deepEqual(health().recovery,{...entry,nextRetryAt:'2026-01-01T00:01:30.000Z'});
  t.mock.timers.tick(60000);await runWorker(e,task,{...recoveryOptions,stream,resumeRun:run});
  assert.equal(e.store.get(task)!.data.processingPause.next,'administrator_review');assert.equal(e.store.get(task)!.data.processingPause.scope,'report');
  assert.equal(e.store.get(run)!.data.providerBackoff.attempt,2);assert.equal((accountMonitor(e,a.token,{view:'open'}) as any).availability,undefined);
  for(const view of ['open','done'] as const){
   const held=(accountMonitor(e,a.token,{view}) as any).processingHealth;
   assert.equal(held.state,'attention_required');assert.deepEqual(held.problems,[{task,state:'attention_required'}]);
   assert.equal(held.message,'Processing needs administrator attention.');assert.ok(!('recovery' in held));
  }
 }finally{e.close();}}
 // An operator switches the resource off during a recovery: nothing is retried
 // on it, so the explicit control is what is shown, until it is switched on again.
 t.mock.timers.setTime(Date.parse(recoveryStart));
 {const {e,m,a,s}=setup();try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional work during an outage.'},'launch').task,stream=await scriptedProvider(unanswered);
  const health=()=>(accountMonitor(e,a.token,{view:'open'}) as any).processingHealth;
  const run=(await runWorker(e,task,{...recoveryOptions,stream})).run;
  t.mock.timers.tick(30000);await runWorker(e,task,{...recoveryOptions,stream,resumeRun:run});
  t.mock.timers.tick(60000);
  unchanged(health());assert.deepEqual(health().recovery,entry);
  e.setResource('simulation',false);
  assert.equal(health().state,'resource_paused');assert.deepEqual(health().problems,[{task,state:'resource_paused'}]);
  assert.equal(health().message,'Processing is waiting for an unavailable resource.');assert.ok(!('recovery' in health()));
  e.setResource('simulation',true);
  unchanged(health());assert.deepEqual(health().recovery,entry);assert.equal(health().message,RECOVERY_MESSAGE);
  // Another condition keeps its own state, problems and message; the recovery is still reported beside it.
  prepare(e,s.token,m.index);
  const failed=e.store.get(worker(e,m.memoir,sendReport(e,s.token,'Fictional report that failed earlier.').batch,'report').task)!;
  failed.state='failed';failed.data.activeSession=null;e.store.put(failed);
  assert.equal(health().state,'attention_required');assert.deepEqual(health().problems,[{task:failed.id,state:'attention_required',reason:'task_failed'}]);
  assert.equal(health().message,'Previous work ended without an answer and will not retry. Inspect the affected requests and recorded failures.');
  assert.deepEqual(health().recovery,entry);
  // Ten minutes after its last retry time with nothing tried since, the record is stale.
  t.mock.timers.tick(10*60000);assert.ok(!('recovery' in health()));
 }finally{e.close();}}
});

test('a catalog retry on the resource of unfinished work is reported from its second failure, and nothing is reported for a resource without such work',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse(recoveryStart)});
 const {e,m,a,dir}=setup();try{
  const config=parseRuntimeConfig({version:1,connections:{fictional:{adapter:'api-key',provider:'simulation',credentialRef:'fictional'}},workloads:Object.fromEntries(['scribe','editor','system-test'].map(role=>[role,{connection:'fictional',model:'catalog-fixture',thinkingLevel:'off'}]))});
  const model:Model<Api>={id:'catalog-fixture',name:'Catalog fixture',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
  // The model answers once, then this processor stops taking turns.
  const answered:InferenceStream=()=>{
   e.pauseProcessing();
   const message:AssistantMessage={role:'assistant',api:model.api,provider:model.provider,model:model.id,stopReason:'toolUse',content:[{type:'toolCall',id:'read-once',name:'read',arguments:{page:'sys_index'}}],
    usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},timestamp:1};
   const out=createAssistantMessageEventStream();out.push({type:'done',reason:'toolUse',message});return out;
  };
  let catalog=false;
  const connections=new Map([['fictional',{resolve:async()=>{if(!catalog)throw new CatalogOffline('models');return {model,stream:answered};}}]]);
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional work waiting for the catalog.'},'launch').task;
  const run=()=>runConfiguredWorker(e,task,config,connections,{maxCalls:5,contextCeiling:32000,charge:()=>1,durable:{storageDir:join(dir,'durable'),lostRequestCharge:1}});
  const health=()=>(accountMonitor(e,a.token,{view:'open'}) as any).processingHealth;
  await assert.rejects(run(),{code:'resource_pause'});
  assert.equal(e.resource('simulation')!.data.providerRetry.attempt,1);unchanged(health());assert.ok(!('recovery' in health()));
  t.mock.timers.tick(30000);
  await assert.rejects(run(),{code:'resource_pause'});
  const retry=e.resource('simulation')!.data.providerRetry;assert.equal(retry.attempt,2);assert.equal(e.store.list('runner').length,0);
  unchanged(health());
  assert.deepEqual(health().recovery,{since:recoveryStart,attempt:2,nextRetryAt:'2026-01-01T00:01:30.000Z'});
  assert.equal(health().message,RECOVERY_MESSAGE);
  // The same record is no one's concern while no unfinished work uses its resource.
  const held=e.store.get(task)!;held.state='finished';e.store.put(held);
  unchanged(health());assert.ok(!('recovery' in health()));assert.equal(health().message,plainMessage);
  held.state='pending';e.store.put(held);assert.equal(health().recovery.attempt,2);
  // The catalog answers at the next probe; the field clears when the model request that follows succeeds.
  for(let i=0;i<12;i++){
   const next=Date.parse(health().recovery.nextRetryAt);t.mock.timers.tick(next-Date.now());
   await assert.rejects(run(),{code:'resource_pause'});
   if(i>=8)assert.equal(Date.parse(health().recovery.nextRetryAt)-Date.now(),15*60000);
  }
  assert.equal(health().recovery.since,recoveryStart);
  assert.equal(e.store.list('usage').length,0);assert.equal(e.store.list('runner').length,0);
  t.mock.timers.tick(15*60000);catalog=true;
  assert.equal((await run()).state,'paused');
  assert.equal(e.resource('simulation')!.data.providerRetry,undefined);
  unchanged(health());assert.ok(!('recovery' in health()));
 }finally{e.close();}
});

test('a recovery is reported only to the audience of the work it delays, and never names private work',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse(recoveryStart)});
 const stream=await scriptedProvider(unanswered);
 const entry={since:recoveryStart,attempt:2,nextRetryAt:'2026-01-01T00:01:30.000Z'};
 const twice=async(e:ReturnType<typeof setup>['e'],task:string)=>{
  const run=(await runWorker(e,task,{...recoveryOptions,stream})).run;
  t.mock.timers.tick(30000);await runWorker(e,task,{...recoveryOptions,stream,resumeRun:run});
  assert.equal(e.store.get(run)!.data.providerBackoff.attempt,2);return run;
 };
 // A member's own report is delayed: that member and the owner see it, another member does not.
 {const {e,m,a}=setup();try{
  const member=e.createAccount(m.memoir,'Fictional Member'),second=e.createAccount(m.memoir,'Second Member');
  const session=e.contexts.open(member.token,'reader');prepare(e,session.token,session.entry);prepare(e,session.token,m.index);
  const request=sendReport(e,session.token,'Fictional member report sent during an outage.').batch,task=e.tasks.launchBatch(request,'launch').task;
  const run=await twice(e,task);
  for(const [token,sees] of [[a.token,true],[member.token,true],[second.token,false]] as const)for(const view of ['open','done'] as const){
   const result=accountMonitor(e,token,{view}) as any,health=result.processingHealth;
   unchanged(health);assert.deepEqual(health.recovery,sees?entry:undefined);
   assert.equal(health.message,sees?RECOVERY_MESSAGE:plainMessage);
   assert.ok(!JSON.stringify(health).includes(task)&&!JSON.stringify(health).includes(run));
   if(!sees)for(const hidden of [task,run,request,'Fictional member report'])assert.ok(!JSON.stringify(result).includes(hidden),hidden);
  }
 }finally{e.close();}}
 // The owner's own report is delayed: no member sees a recovery.
 t.mock.timers.setTime(Date.parse(recoveryStart));
 {const {e,m,a,s}=setup();try{
  const member=e.createAccount(m.memoir,'Fictional Member');
  prepare(e,s.token,m.index);
  const task=e.tasks.launchBatch(sendReport(e,s.token,'Fictional owner report sent during an outage.').batch,'launch').task;
  await twice(e,task);
  assert.deepEqual((accountMonitor(e,a.token,{view:'open'}) as any).processingHealth.recovery,entry);
  const theirs=(accountMonitor(e,member.token,{view:'open'}) as any).processingHealth;
  unchanged(theirs);assert.ok(!('recovery' in theirs));assert.equal(theirs.message,plainMessage);
 }finally{e.close();}}
 // Private editor work is delayed: the owner sees the one safe aggregate, with
 // no identifier of that work anywhere in the result; a member sees nothing.
 t.mock.timers.setTime(Date.parse(recoveryStart));
 {const {e,m,a}=setup();try{
  const member=e.createAccount(m.memoir,'Fictional Member');
  const task=fixtureEditor(e,m.memoir,'PRIVATE-editor-assignment').task;
  assert.equal(e.store.get(task)!.data.role,'editor');
  const run=await twice(e,task);
  for(const view of ['open','done'] as const){
   const owner=accountMonitor(e,a.token,{view}) as any;
   unchanged(owner.processingHealth);assert.deepEqual(owner.processingHealth.recovery,entry);
   for(const hidden of [task,run,'PRIVATE',e.store.get(run)!.data.session])assert.ok(!JSON.stringify(owner).includes(hidden),hidden);
   const theirs=accountMonitor(e,member.token,{view}) as any;
   unchanged(theirs.processingHealth);assert.ok(!('recovery' in theirs.processingHealth));
   for(const hidden of [task,run,'PRIVATE'])assert.ok(!JSON.stringify(theirs).includes(hidden),hidden);
  }
 }finally{e.close();}}
});
