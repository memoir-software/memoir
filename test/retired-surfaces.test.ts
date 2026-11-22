import {setup as nativeSetup} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {contextIdFromText} from '../src/context-id.ts';
import {mcpClient} from './direct-client.ts';

// Memoir 0.2 retired quick notes, user tasks, hook profiles and the
// conversation field (#546), then outside requests, one-call save and
// batching for the outbox (#547), then internal held reports, per-message
// originals and the internal feedback tool for packages and outboxes (#548),
// then the owner's own commands and topics, replaced by the editor's tools
// and messages (#550), then the per-lane supervisors for the dispatcher
// (#549), then the outbox and package names, for unsent items, batches and one
// command per item kind, and the unsent-batch commands for one held command
// (#557), then the issue command, renamed report again (#686). Nothing may
// answer to them any more.
const retiredCommands=['report','memory','note','task_start','task_list','task_join','task_scratchpad','task_handoff','task_finish','task_close',
  'save','sourceAdmit','requestDraft','requestRevise','requestAmend','requestWithdraw','requestReview','requestRelease','requestWait','requestRead','requests','test_feedback','owner_scribe_draft','owner_message_draft',
  'owner_status','owner_commission','owner_discussion','owner_editor_save','owner_messages','owner_message','owner_read','owner_reply','owner_attention',
  'outbox_add','outbox_source','outbox','outbox_delete','packages','package_read','unsent_send','unsent_discard','issue'];
const text=(r:any)=>r.content[0].text as string;

test('no retired command, field, header, host method or server route remains',async()=>{
  const {e,m}=nativeSetup(undefined,{systemPages:loadSystem(),title:'Fictional workshop'}),a=e.createAccount(m.memoir,'Fictional reader');
  const server=createMemoryService(e);server.listen(0,'127.0.0.1');await once(server,'listening');
  const base=`http://127.0.0.1:${(server.address() as any).port}`,mcp=await mcpClient(`${base}/v1/commands`,a.token);
  let id=0;
  const rpc=async(method:string,params?:unknown,headers:Record<string,string>={})=>(await (await fetch(mcp.endpoint,{method:'POST',
    headers:{'content-type':'application/json',authorization:`Bearer ${mcp.token}`,...headers},body:JSON.stringify({jsonrpc:'2.0',id:++id,method,params})})).json()) as any;
  const call=async(args:Record<string,unknown>,headers:Record<string,string>={})=>(await rpc('tools/call',{name:'memoir',arguments:args},headers)).result;
  try{
    const [tool]=(await rpc('tools/list')).result.tools;
    assert.deepEqual(Object.keys(tool.inputSchema.properties),['command','context','arguments']);
    const startup=await call({command:'startup'}),context=contextIdFromText(text(startup))!;assert.ok(context,text(startup));
    const commands=JSON.parse(text(await call({command:'help',context,arguments:{memoir:'memoir'}}))).commands as string[];
    assert.deepEqual(commands.filter(c=>retiredCommands.includes(c)),[]);
    for(const command of retiredCommands)
      assert.equal(JSON.parse(text(await call({command,context,arguments:{memoir:'memoir'}}))).error,'unknown_command',command);
    // The conversation field is not an alias of context.
    assert.equal(JSON.parse(text(await call({command:'status',conversation:context,arguments:{memoir:'memoir'}}))).error,'invalid_arguments');
    for(const method of ['memoir/openNotes','memoir/taskContext','memoir/access','memoir/unsent'])assert.equal((await rpc(method,{context})).error.code,-32601,method);
    // A hooks declaration changes nothing: every host gets the same teaching.
    const page=async(headers:Record<string,string>)=>text(await call({command:'read',context,arguments:{memoir:'system',page:'save'}},headers));
    assert.equal(await page({'X-Memoir-Hooks':'none'}),await page({'X-Memoir-Hooks':'present'}));
    // The server's own MCP and account routes are gone (#1212); only /v1/commands answers.
    for(const path of ['/v1/mcp','/v1/memory']){
      const retired=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${a.token}`},body:JSON.stringify({method:'task/close',params:{task:'t',key:'k'}})});
      assert.equal(retired.status,404,path);
    }
  }finally{await mcp.close();server.close();server.closeAllConnections();e.close();}
});

test('no source, teaching or engine operation keeps the retired mechanisms',()=>{
  const sources=(directory:URL):string[]=>readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()
    ?sources(new URL(`${entry.name}/`,directory)):entry.name.endsWith('.ts')?[readFileSync(new URL(entry.name,directory),'utf8')]:[]);
  // The #686 conversion names the old report forms it converts.
  const code=sources(new URL('../src/',import.meta.url)).filter(text=>!text.includes('export function migrateReportNames')).join('\n');
  for(const pattern of [/'report_draft'|'report_withdraw'|'request_review'|'request_release'|'editor_outcome_draft'/,/data\.originals|launchWorker/,/x-memoir-hooks/i,/x-memoir-runtime/i,/openNotes/,/taskContext/,/hookless/,/_memoirContext|_memoirSignature/,/memory-identity/,/conversation-id/,/batching\.ts|memory-queue\.ts|request-progress\.ts|request-wait\.ts/,/[a-z-]*supervisor\.ts|Supervisor\b/,/owner-attention\.ts|editor_owner_draft|owner-commission|editor-owner|owner-editor|owner-answer/,/outbox|Outbox|launchPackage|kind='package'|'package',|\be\.packages\b|package_read|package-wait|package-progress|unsent_send|unsent_discard|unsentSend|unsentDiscard/,/task\/close|closeAccountTask/,/issue-dispatch|issueBatch|outcome_issue|sys_issue|issue scribe/])
    assert.doesNotMatch(code,pattern);
  assert.equal(loadSystem().some(p=>p.body.includes('{{hooks')||p.name.endsWith('-hookless')||['tasks','task-legs','task-leg-work','task-external-close','external-task-interface','contribute','source-admission','coordinated-saves','many-memories','owner-results','issue','issue-help'].includes(p.name)),false);
  // Every role learns unsent items and batches, with no old outbox or package operations (#557).
  for(const p of loadSystem())assert.doesNotMatch(`${p.name}\n${p.body}`,/outbox|package_read|package-wait|package-progress|unsent_send|unsent_discard|unsent batch/i,p.name);
  // Editorial issues are current; the old issue command and scribe role are retired.
  for(const p of loadSystem())assert.doesNotMatch(`${p.name}\n${p.body}`,/\bissue\(|`issue`|\bissue[- ](scribe|batch|outcome|guidance|help|route|work|role|task)|sys_issue/i,p.name);
  const {e}=nativeSetup();
  try{
    const members=(o:object)=>Object.getOwnPropertyNames(Object.getPrototypeOf(o));
    for(const name of ['note','taskStart','taskJoin','taskList','taskScratchpad','taskHandoff','taskFinish','closeUserTask','launchExternal','launchExternalCommand',
      'save','sourceAdmit','requestDraft','requestRevise','requestAmend','requestSend','requestWait','releaseHeld','requestReadingContext','memoryBatchPlan','memoryBatchAdmission','launchMemoryBatch','launchIssueReport','ownerScribeDraft','ownerMessageDraft',
      'reportDraft','requestWithdraw','requestReview','requestRelease','ownsHeldRequest','requestRoute','outcomeDraft','reportAccess','launchWorker',
      'ownerStatus','ownerCommission','launchOwnerScribe','ownerEditorSave','ownerMessage','ownerMessages','ownerAttention','ownerDiscussion','ownerReply','controlMessage','ownerDraft',
      'outbox','packages','launchPackage','packageTask','unsentSend','unsentDiscard'])
      for(const area of [e,e.contexts,e.tasks,e.editor,e.unsent,e.batches])assert.equal(members(area).includes(name),false,name);
  }finally{e.close();}
});
