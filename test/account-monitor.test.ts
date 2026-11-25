import {setupUnit} from './native-helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync,writeFileSync,mkdtempSync,unlinkSync,mkdirSync,statSync,statfsSync,existsSync,truncateSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {hostname,tmpdir} from 'node:os';
import {failurePlan} from '../src/failure-state.ts';
import {Engine} from '../src/engine/core.ts';
import {accountMonitor} from '../src/account-monitor.ts';
import {storageUsage} from '../src/storage-usage.ts';
import {commandsClient} from './direct-client.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {loadSystem} from '../src/system.ts';
import {setup,prepare,worker,sendReport} from './helpers.ts';
import {row} from '../src/store.ts';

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
  assert.equal(first.requests[0].answeredAt,expected[0].at);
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
  e.resources.put(row('resource','simulation','',{available:false,providerRetry:{attempt:2,nextRetryAt:'2026-01-01T00:01:00.000Z'}}));
  e.store.put(row('task','private-editor',m.memoir,{role:'editor',resource:'simulation',processingPause:{next:'automatic_retry',nextRetryAt:'2026-01-01T00:01:00.000Z'}},'','','running'));
  const result=accountMonitor(e,a.token,{view:'open'}) as any;
  assert.equal(result.processingHealth.state,'resource_paused');
  assert.deepEqual(result.processingHealth.problems,[{task:w.task,state:'resource_paused'},{scope:'private_processing',state:'resource_paused'}]);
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
