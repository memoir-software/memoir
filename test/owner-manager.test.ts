import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {Engine} from '../src/engine/core.ts';
import {deliver} from '../src/engine/messages.ts';
import {createUnitInstallation} from '../src/unit-creation.ts';
import {loadSystem} from '../src/system.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {ConnectionBridge} from '../src/connection-bridge.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {runAccountCommand} from '../src/account-commands.ts';
import {editorTools} from '../src/editor-tools.ts';
import {MemoirTool} from '../src/memoir-tool.ts';
import {workerTools} from '../src/runner.ts';
import {hostedClient} from './direct-client.ts';
import {prepare,markdown,editor,pendingBatch,attachFixtureResources} from './helpers.ts';
const key=()=>crypto.randomUUID();
const decode=(r:any)=>JSON.parse(r.content[0].text.split('\n')[0]);
const decode0=(r:any)=>r.content[0].text.split('\n')[0] as string;
const ownerTools=editorTools(false).map(t=>t.name);
const editorMemoryOpening='This private editorial record preserves decisions about the fictional workshop catalog and the reasons future editors will need when reconsidering them. It distinguishes the owner’s direction from an editor’s interpretation, so later work can explain which choices were requested and which remain open to judgment. The record supplies context for maintaining the catalog; it is not the public catalog itself and does not make private deliberations available to ordinary readers. A later editor should keep the supported direction with its source, revisit it when circumstances change, and preserve uncertainty about choices the owner has not settled.';
function fixture(){
  const directory=join(mkdtempSync(join(tmpdir(),'owner-editor-')),'unit');
  const {engine:e,unit}=createUnitInstallation(directory,'Fictional workshop',key(),null,{systemPages:loadSystem()});
  const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope};
  const host=attachFixtureResources(e,directory+'.host.sqlite');e.attachFeedbackState(host);e.setResource('simulation',true);
  const owner=e.createCredential(m.memoir,'Fictional owner','owner'),participant=e.createCredential(m.memoir,'Fictional contributor');
  const a={account:owner.credential,token:owner.token},other={account:participant.credential,token:participant.token};
  e.fund(m.memoir,100000,key());
  const s=e.contexts.open(a.token,key());prepare(e,s.token,s.entry);prepare(e,s.token,m.index);
  const peer=e.contexts.open(other.token,key());prepare(e,peer.token,peer.entry);prepare(e,peer.token,m.index);
  return {e,m,a,other,s,peer,directory,path:join(directory,'unit.sqlite')};
}
const start=(e:Engine,task:string)=>{const w=e.tasks.start(task,key(),key());prepare(e,w.token,w.entry);for(const p of w.required)prepare(e,w.token,p);return {...w,task};};

test('outside task inspection includes authorized working state without the internal full argument',async()=>{
 const {e,m,a,other,peer}=fixture();try{
  const mgr=editor(e,m.memoir,peer.token),plan='Compare the fictional catalog routes before proposing any changes.';
  e.tasks.scratchpad(mgr.token,plan,key());
  const b=new MemoryBridge(e,a.token),tool=new MemoirTool({list:async()=>({tools:b.list()}),call:(name,args,context,k)=>b.callAsync(name,args,context,k)});
  await tool.call('startup',{},'owner-inspection',key());
  const status=decode(await tool.call('editor_status',{memoir:'memoir'},'owner-inspection',key())),task=status.backgroundEditor.task;
  const outside=b.list().find(t=>t.name==='task_inspect')!;
  assert.equal(b.list().some(t=>t.name==='task_wait'),false);
  assert.ok(workerTools(e,mgr.token,'editor').some(t=>t.name==='task_wait'));
  // The owner also reads this page before inspecting the editor's work.
  assert.match(e.store.get('sys_editor-inspection')!.data.body,/In an editor task, use `task_wait`/);
  assert.equal(Object.hasOwn(outside.inputSchema.properties,'full'),false,'The outside schema remains unchanged.');
  const rejected=decode(await tool.call('task_inspect',{memoir:'memoir',task,full:true},'owner-inspection',key()));
  assert.equal(rejected.error,'invalid_arguments');assert.match(rejected.message,/Unexpected argument: full/);
  const inspect=workerTools(e,mgr.token,'editor').find(t=>t.name==='task_inspect')!;
  const internal=async(full:boolean)=>decode(await inspect.execute(key(),inspect.prepareArguments!({task,...(full?{full}: {})}) as any));
  assert.equal((await internal(false)).scratchpad,undefined);
  const detailed=await internal(true);assert.equal(detailed.scratchpad,plan);assert.equal(detailed.assignment,e.store.get(mgr.task)!.data.assignment);
  e.editor.consider(mgr.token,'The fictional rules condition was inspected; no page change was necessary.',key());
  e.tasks.finish(mgr.token,'success','Checked the fictional routes; no change was needed.',key());
  const result=decode(await tool.call('task_inspect',{memoir:'memoir',task},'owner-inspection',key()));
  assert.equal(result.state,'finished');assert.equal(result.outcome,'success');assert.equal(result.completion,'Checked the fictional routes; no change was needed.');
  assert.equal(result.assignment,detailed.assignment);assert.equal(result.scratchpad,plan);assert.equal(result.handoff,'');
  const ordinary=new MemoryBridge(e,other.token),reader=new MemoirTool({list:async()=>({tools:ordinary.list()}),call:(name,args,context,k)=>ordinary.callAsync(name,args,context,k)});
  await reader.call('startup',{},'ordinary-inspection',key());
  assert.equal(decode(await reader.call('task_inspect',{memoir:'memoir',task},'ordinary-inspection',key())).error,'unavailable','A task ID gives no access to the editor’s private parent work.');
 }finally{e.close();}
});

test('editor tools are offered only on the owner\'s own memoir; an ordinary account is refused',async()=>{
 const f=fixture(),{e,m,a,other,s,peer}=f;let foreign:ReturnType<typeof fixture>|undefined;const clients:{close():Promise<void>}[]=[];const server=createMemoryService(e);server.listen(0,'127.0.0.1');await once(server,'listening');try{
  // The engine is the boundary: every editor operation refuses an ordinary account.
  assert.throws(()=>e.editor.overview(peer.token),{code:'owner_required'});
  assert.throws(()=>e.editor.inbox(peer.token),{code:'owner_required'});
  assert.throws(()=>e.editor.authority(e.session(peer.token)),{code:'owner_required'});
  assert.throws(()=>e.unsent.add(peer.token,m.editor,{kind:'report',text:'Private direction.'},key()),{code:'unavailable'});
  // Only the owner messages the editor; an ordinary account escalates through a report.
  assert.throws(()=>e.unsent.add(peer.token,m.memoir,{kind:'message',text:'Please reorganize.'},key()),{code:'message_kind'});
  assert.throws(()=>e.unsent.add(peer.token,m.memoir,{kind:'message',text:'Hello.',to:'Fictional owner'},key()),{code:'message_kind'});
  // The owner has no editor task: task-bound intake stays with the background editor.
  assert.equal(e.editor.overview(s.token).editorMemory.memoir,m.editor);
  assert.throws(()=>e.editor.read(s.token,'msg-fictional'),{code:'editor_task_required'});
  // Another memoir's ownership gives nothing here; neither does an ambiguous one.
  foreign=fixture();
  // Separate-unit tokens are unknown locally; this is not a connected-reader revocation check.
  const away=foreign.s;
  assert.throws(()=>e.unsent.add(away.token,m.editor,{kind:'report',text:'x'},key()),{code:'unavailable'});
  // A credential scoped to ordinary memory cannot address private editor memory.
  const limited=e.replaceCredentialSecret(a.account,[m.memoir]),limitedSession=e.contexts.open(limited.token,key());prepare(e,limitedSession.token,limitedSession.entry);prepare(e,limitedSession.token,m.index);
  assert.throws(()=>e.unsent.add(limitedSession.token,m.editor,{kind:'report',text:'x'},key()),{code:'unavailable'});
  assert.throws(()=>e.editor.destination(limitedSession.token,m.editor),{code:'unavailable'});
  // Restore this fixture's owner secret for the following transport checks.
  const restored=e.replaceCredentialSecret(a.account,null);a.token=restored.token;
  // help lists them only on owner connections, local, remote and multi alike.
  const names=(b:{list():any[]})=>b.list().map(t=>t.name);
  assert.deepEqual(ownerTools.filter(n=>!names(new MemoryBridge(e,a.token)).includes(n)),[]);
  assert.deepEqual(ownerTools.filter(n=>names(new MemoryBridge(e,other.token)).includes(n)),[]);
  const ordinary=new MemoryBridge(e,other.token).list();
  assert.equal(ordinary.some(t=>t.name==='message'),false);assert.equal(ordinary.some(t=>'to' in t.inputSchema.properties),false);
  // The owner's startup names the extra powers in one line; an ordinary account's says nothing of them.
  assert.match(decode0(await new MemoryBridge(e,a.token).callAsync('startup',{},'owner-start',key())),/Your connection to memoir has owner permission\. To inspect editorial work or convey the owner's direction, read → \[\[system:owner\]\]/);
  assert.doesNotMatch(decode0(await new MemoryBridge(e,other.token).callAsync('startup',{},'peer-start',key())),/You own|system:owner/);
  const remote=await hostedClient(`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,a.token);clients.push(remote);await remote.startup();
  // Private editor memory has its own name; no ID is shown (#742).
  const status=decode(await remote.call('editor_status',{memoir:'memoir'}));
  assert.deepEqual(status.editorMemory,{memoir:'memoir-editor-memory',index:'memoir-editor-memory:index'});
  assert.equal('guidance' in status||'writing' in status,false);
  const outsider=await hostedClient(`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,other.token);clients.push(outsider);await outsider.startup();
  assert.equal(decode(await outsider.call('editor_status',{memoir:'memoir'})).error,'unknown_command');
  const multi=new ConnectionBridge(e,{name:'owned',credential:a.token});
  assert.deepEqual(ownerTools.filter(n=>!names(multi).includes(n)),[]);
  await multi.callAsync('startup',{},'multi',key());
  assert.equal(decode(await multi.callAsync('editor_status',{memoir:'owned'},'multi',key())).backgroundEditor,null);
  assert.equal((await multi.callAsync('editor_status',{memoir:'no-such-memoir'},'multi',key())).isError,true);
 }finally{for(const c of clients)await c.close();await new Promise<void>(r=>{server.close(()=>r());server.closeAllConnections();});foreign?.e.close();e.close();}
});

test('the owner writes editor memory through the unsent items; it stays private to the owner',()=>{
 const {e,m,s,peer}=fixture();try{
  const index=e.store.get(m.editor)!.data.index;prepare(e,s.token,index);
  e.unsent.source(s.token,m.editor,{title:'Fictional owner, October 18, 2026',content:'Please organize the catalog by delivery date.'},key());
  e.unsent.add(s.token,m.editor,{kind:'report',text:'The owner prefers the catalog organized by delivery date.',pages:['index']},key());
  // A page of the ordinary memoir is not one the editor memory's scribes can find by name.
  assert.throws(()=>e.unsent.add(s.token,m.editor,{kind:'report',text:'x',pages:['missing-page']},key()),{code:'relevant_page'});
  const sent=e.unsent.send(s.token,m.editor,key()),p=e.store.get(sent.batches[0].batch)!;
  assert.equal(p.memoir,m.editor);
  // Private saving uses the same report lane and does not wait for editorial work.
  const pending=pendingBatch(e,m.editor,'report');assert.equal(pending,p.id);
  const w=start(e,e.tasks.launchBatch(pending!,key()).task!);assert.equal(e.session(w.token).data.role,'report');
  assert.match(JSON.stringify(e.batches.read(w.token)),/delivery date/);
  const [source]=p.data.sources as string[];prepare(e,w.token,index);e.sourceRead(w.token,source);
  e.prepareEdit(w.token,index);
  e.draft(w.token,index,markdown('Index',editorMemoryOpening+`\n\nThe owner prefers organizing the catalog by delivery date.[^direction]\n\n[^direction]: ${source}`),key());
  e.prepareEdit(w.token,index);
  e.publish(w.token,e.review(w.token,'Retain owner direction','Faithful fictional source.',[source],key()).token,key());
  e.batches.confirm(w.token,{item:1,result:'saved',pages:[index]},key());e.tasks.finish(w.token,'success','Retained private direction.',key());
  assert.equal(e.batches.wait(s.token,p.id).progress,'completed');
  assert.throws(()=>e.read(peer.token,index),{code:'unavailable'});assert.throws(()=>e.sourceRead(peer.token,source),{code:'unavailable'});
  const exported=e.exportMemoir(s.token,m.memoir);assert.equal(exported.sources.some(v=>v.id===source),false);
  // The editor may report its own observations to ordinary memory, but cannot
  // introduce outside source excerpts there or address an unrelated memoir.
  const mgr=editor(e,m.memoir,peer.token);
  assert.equal(e.unsent.add(mgr.token,m.memoir,{kind:'report',text:'I opened the workshop index during this fictional editorial task.'},key()).item,1);
  assert.throws(()=>e.unsent.source(mgr.token,m.memoir,{title:'Outside note',content:'New outside testimony.'},key()),{code:'unavailable'});
  assert.throws(()=>e.unsent.add(mgr.token,'unrelated-memoir',{kind:'report',text:'No cross-memoir authority.'},key()),{code:'unavailable'});
  assert.equal(e.unsent.add(mgr.token,m.editor,{kind:'report',text:'Retain the catalog decision.'},key()).item,1);
  assert.equal(e.unsent.source(mgr.token,m.editor,{title:'Fictional editorial observation',content:'I opened the private editorial index during this task.'},key()).source,1);
 }finally{e.close();}
});

test('the owner\'s bridge names private editor memory and directs native editorial work without a separate writer (#742)',async()=>{
 const {e,m,a,other,s}=fixture();try{
  const b=new MemoryBridge(e,a.token),call=async(name:string,args:any={})=>decode(await b.callAsync(name,{memoir:'memoir',...args},'owner',key()));
  await b.callAsync('startup',{},'owner',key());
  assert.deepEqual(b.list().filter(t=>Object.hasOwn(t.inputSchema.properties,'memory')).map(t=>t.name),[]);
  // Private saving names its destination as any memoir does; it launches no writer directly.
  for(const [memoir,target] of [['memoir-editor-memory',m.editor]]){
   assert.equal((await call('source',{memoir,title:'Fictional owner, October 18, 2026',excerpt:'Keep topics brief.'})).source,1);
   assert.equal((await call('contribute',{memoir,text:'The owner prefers brief topics.',pages:['index'],sources:[1]})).item,1);
   assert.equal((await call('unsent',{memoir})).items.length,1);
   const sent=await call('send',{memoir});assert.equal(e.store.get(sent.batches[0].batch)!.memoir,target);
   assert.equal(e.editor.eligibility(m.memoir).eligible,false,'Private contribution alone does not direct editorial work.');
  }
  assert.deepEqual((await call('unsent')).items,[]);
  // Naming grants nothing: a memoir outside the owner's care is refused.
  assert.equal((await call('contribute',{memoir:'system',text:'x',sources:'own account'})).error,'unavailable');
  assert.equal((await call('message',{memoir:'no-such-memoir',text:'No outside grant.'})).error,'memoir_unavailable');
  // A non-owner naming the editor memory is refused as for an unknown memoir.
  const ordinary=new MemoryBridge(e,other.token);await ordinary.callAsync('startup',{},'other',key());
  const as=async(args:any)=>decode(await ordinary.callAsync('contribute',{text:'x',...args,sources:'own account'},'other',key()));
  assert.deepEqual(await as({memoir:'memoir-editor-memory'}),await as({memoir:'no-such-memoir'}));
  // An old caller's retired field is refused, saying to name the memoir.
  const tool=new MemoirTool({list:async()=>({tools:b.list()}),call:(name,args,context,k)=>b.callAsync(name,args,context,k)});
  const retired=decode(await tool.call('send',{memoir:'memoir',memory:'editor'},'owner',key()));
  assert.equal(retired.error,'invalid_arguments');assert.match(retired.message,/Unexpected argument: memory\. memory is retired: name the memoir instead, such as personal-editor-memory\.$/);
  assert.equal(b.list().some(t=>t.name==='editor_scribe_launch'),false);
  for(const memoir of ['memoir','memoir-editor-memory'])assert.equal(decode(await tool.call('editor_scribe_launch',{memoir,role:'report',assignment:'No separate writer.',required:['index']},'owner',key())).error,'unknown_command');
  assert.equal(e.store.list('scribe-launch').length,0);
  assert.equal((await call('message',{text:'Make the index easier to navigate.',pages:['index']})).item,1);
  const sendKey=key(),sent=decode(await b.callAsync('send',{memoir:'memoir'},'owner',sendKey));
  assert.deepEqual(decode(await b.callAsync('send',{memoir:'memoir'},'owner',sendKey)),sent,'Retrying the same send creates no second direction.');
  const [direction]=e.editor.pending(s.token);assert.ok(direction);
  assert.deepEqual(e.editor.candidates(m.memoir).map(w=>({id:w.id,kind:w.kind})),[{id:direction.id,kind:'message'}]);
  const message=e.store.get(direction.id)!;assert.deepEqual(message.data.pages.map((p:any)=>p.page),[m.index]);
  const launched=e.editor.launch(m.memoir,{trigger:direction.id},key());assert.ok(launched.task);
  const task=e.store.get(launched.task!)!;assert.equal(task.data.role,'editor');assert.equal(task.memoir,m.memoir);
  assert.equal('memory' in task.data,false);assert.equal(e.editor.eligibility(m.memoir).eligible,false,'The assigned direction cannot launch a duplicate task.');
 }finally{e.close();}
});

test('the editor messages an account, which sees it unprocessed at its next startup until message_done',async()=>{
 const {e,m,a,other,s,peer}=fixture();try{
  const mgr=editor(e,m.memoir,peer.token);
  assert.throws(()=>e.unsent.add(mgr.token,m.memoir,{kind:'message',text:'To myself.',to:`editor:${m.memoir}`},key()),{code:'message_recipient'});
  assert.throws(()=>e.unsent.add(mgr.token,m.memoir,{kind:'message',text:'x',to:`report:${m.memoir}`},key()),{code:'message_recipient'});
  e.unsent.add(mgr.token,m.memoir,{kind:'message',text:'Should the catalog follow delivery dates or suppliers? See editor memory for the tradeoffs.',to:'Fictional owner'},key());
  e.unsent.add(mgr.token,m.memoir,{kind:'message',text:'Your report was handled.',to:other.account},key());
  // The editor's unsent items go at its handoff or finish.
  assert.deepEqual(e.unsent.sendInternal(e.session(mgr.token))!.delivered,[1,2]);
  const [question]=e.store.list('message',{state:'pending'}).filter(r=>r.data.recipient===a.account);
  assert.equal(question.data.sender,`editor:${m.memoir}`);
  const bridge=new MemoryBridge(e,a.token);
  assert.match((await bridge.callAsync('startup',{},'fresh',key())).content[0].text,/This account has 1 unprocessed message/);
  // Accounts do not message each other: the owner's peer reaches only the editor.
  assert.throws(()=>e.unsent.add(peer.token,m.memoir,{kind:'message',text:'Hi owner.',to:a.account},key()),{code:'message_kind'});
  const done=(credential:string,message:string)=>runAccountCommand(e,{name:'memoir',credential},'message_done',{message});
  assert.equal((done(other.token,question.id) as any).isError,true);
  assert.equal(decode(done(a.token,question.id)).status,'done');assert.equal(decode(done(a.token,question.id)).status,'done');
  assert.doesNotMatch((await bridge.callAsync('startup',{},'later',key())).content[0].text,/unprocessed/);
  // The owner, acting as editor, messages an account too, and the background editor without to.
  e.unsent.add(s.token,m.memoir,{kind:'message',text:'Thanks for the report; it is being handled.',to:'Fictional contributor'},key());
  e.unsent.add(s.token,m.memoir,{kind:'message',text:'Look at the shipping area next.'},key());e.unsent.send(s.token,m.memoir,key());
  assert.equal(e.store.list('message',{state:'pending'}).filter(r=>r.data.recipient===other.account).length,2);
  const waiting=e.editor.pending(s.token).filter(m=>m.kind==='message');assert.equal(waiting.length,1);assert.equal(waiting[0].information,'Look at the shipping area next.');
  assert.equal(e.store.get(waiting[0].id)!.state,'pending');
 }finally{e.close();}
});

test('the owner inspects activity and assigned editor messages without delivering or concluding them',()=>{
 const {e,m,s}=fixture();try{
  const activity=e.editor.activity(s.token,{days:7});assert.equal(activity.scope,'owner_window');assert.equal(activity.window.days,7);
  // Both views say from when activity is retained: founding, or a migration that dropped earlier tasks and events (#667).
  const since=e.store.db.prepare('SELECT value FROM config WHERE key=?').get(`usage-since:${m.memoir}`)!.value;
  assert.equal(activity.coverageSince,since);
  e.store.db.prepare('UPDATE config SET value=? WHERE key=?').run('2026-10-20T18:40:00.000Z',`usage-since:${m.memoir}`);
  assert.equal(e.editor.activity(s.token,{days:7}).coverageSince,'2026-10-20T18:40:00.000Z');
  assert.ok(activity.changes.every((c:any)=>c.at>=activity.window!.from));
  const explored=e.editor.explore(s.token);assert.equal(explored.target.page,m.index);
  // Auxiliary notices accompany independently qualified work; they never start it.
  const notice=deliver(e,{memoir:m.memoir,sender:'engine',recipient:`editor:${m.memoir}`,kind:'developer-notice',text:'Review the updated fictional catalog guidance.',fields:{replyRequired:true}});
  assert.equal(e.editor.eligibility(m.memoir).eligible,false);
  e.unsent.add(s.token,m.memoir,{kind:'message',text:'Inspect whether the catalog index remains useful to newcomers.'},key());e.unsent.send(s.token,m.memoir,key());
  const direction=e.editor.candidates(m.memoir).find(w=>w.kind==='message')!;assert.ok(direction);
  // The editor's own task sees its fixed interval; the owner's view never delivers its intake.
  const mgr=start(e,e.editor.launch(m.memoir,{trigger:direction.id},key()).task!);assert.equal(e.editor.activity(mgr.token).scope,'current_editor_task');
  assert.equal(e.editor.activity(mgr.token).coverageSince,'2026-10-20T18:40:00.000Z');
  assert.equal(e.editor.pending(s.token).length,2);assert.equal(e.editor.status(mgr.token).remainingMessages,2);
  assert.equal(e.store.get(notice)!.state,'pending');assert.equal(e.store.get(direction.id)!.state,'pending');
  // Status lists what the task still owes before finish, in order (#462).
  assert.deepEqual(e.editor.status(mgr.token).closing!.map(step=>[step.operation,step.count,step.ids]),[
   ['contribute',undefined,undefined],
   ['editor_message_read',2,[notice,direction.id]],['editor_conclude',1,[notice]],['editor_consider',undefined,undefined],['contribute',undefined,undefined],['task_finish',undefined,undefined],
  ]);
  assert.throws(()=>e.editor.conclude(mgr.token,notice,'Read-only owner inspection is not task delivery.',key()),{code:'editor_message_unread'});
  e.editor.read(mgr.token,notice);assert.equal(e.editor.status(mgr.token).remainingMessages,1);
  e.editor.conclude(mgr.token,notice,'Checked the fictional guidance for the assigned investigation.',key());
  assert.equal(e.store.get(notice)!.state,'replied');assert.equal(e.store.get(direction.id)!.state,'pending');
 }finally{e.close();}
});
