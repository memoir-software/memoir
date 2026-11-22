import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openUnitEngine} from '../src/unit-engine.ts';
import {setup,sendMemory,fixtureScribe,attachFixtureResources,dispatcher} from './helpers.ts';
import {foundingText} from './recovery-fixture.ts';

const child=join(import.meta.dirname,'recovery-fixture.ts');
test('a fresh process replays a committed publication result and finishes only its missing handling',async()=>{
 const reproduce='node tools/run-tests.ts test/recovery-publication.slow.test.ts';
 const x=setup();
 const batch=sendMemory(x.e,x.s.token,'Clarify the introduction from the supplied founding statement.',{source:{title:'Fixture founding statement',content:foundingText},pages:['index']}).batch;
 const source=x.e.store.get(batch)!.data.sources[0] as string;
 const task=fixtureScribe(x.e,x.m.memoir,{assignment:'Clarify the founding introduction and answer the original.',batch},'task').task;
 x.e.close();
 const processRun=(resume=false)=>spawnSync(process.execPath,[child,x.path,task,x.hostPath,...(resume?['resume']:[])],{encoding:'utf8',timeout:120000});
 const open=()=>{const e=openUnitEngine(dirname(x.path));attachFixtureResources(e,x.hostPath);return e;};
 const killed=processRun();
 assert.equal(killed.signal,'SIGKILL',[
  'Interrupt the worker after publication commits.',
  `Worker exit: ${killed.status}; signal: ${killed.signal}.`,
  killed.error?.message,killed.stderr,
  `Reproduce: ${reproduce}`,
 ].filter(Boolean).join('\n'));
 const before=open();
 let run:string,session:string,publication:unknown,page:unknown,sourceRecords:unknown,receipt:unknown,balance:number;
 try{
  const r=before.store.list('runner',{parent:task});assert.equal(r.length,1);run=r[0].id;session=r[0].data.session;
  assert.equal(r[0].state,'running');assert.equal(r[0].data.calls,7);
  assert.equal(before.tasks.status(task).session,session);assert.equal(before.tasks.status(task).state,'running');
  const publications=before.store.list('publication',{parent:task});assert.equal(publications.length,1);
  publication=publications[0];assert.equal(publications[0].data.task,task);assert.deepEqual(publications[0].data.sources,[source]);
  const publishedPage=before.page(x.m.index);page=publishedPage;assert.equal(publishedPage.body,`${foundingText}[^founding]\n\n[^founding]: ${source}`);
  sourceRecords=before.store.list('source');assert.equal(before.store.get(source)!.data.content,foundingText);
  const effect=before.store.receipt(session,'call-7');assert.ok(effect,'The publication effect committed before the process died.');
  assert.equal(JSON.parse(effect.input)[0],'publish');assert.equal(effect.output.publication,publications[0].id);receipt=effect;
  assert.equal(before.store.get(batch)!.state,'pending');
  const usage=before.store.list('usage',{parent:task});assert.equal(usage.length,7);assert.ok(usage.every(u=>u.state==='known'&&u.data.amount===1));
  assert.equal(before.store.get(task)!.data.spent,7);assert.equal(before.store.list('incident').length,0);
  assert.equal(before.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='reply'").get(task)!.n,0);
  balance=before.store.get(`budget:${x.m.memoir}`)!.data.balance;
 }finally{before.close();}
 // Independently prove Pi lacks the result, rather than inferring the kill
 // point merely from the fixture's signal or Memoir's committed publication.
 const storage=join(dirname(x.path),'durable'),files=readdirSync(storage).filter(f=>f.endsWith('.sqlite'));assert.equal(files.length,1);
 const pi=new DatabaseSync(join(storage,files[0]),{readOnly:true});
 try{
  const live=pi.prepare("SELECT json_extract(record,'$.kind') AS kind,json_extract(record,'$.state.checkpoint.phase') AS phase FROM tasks WHERE status!='terminal'").all();
  assert.deepEqual(live.map(r=>`${r.kind}:${r.phase}`).sort(),['pi.generation:tools','pi.tool:execute']);
  const entries=pi.prepare("SELECT json_extract(record,'$.kind') AS kind,json_extract(record,'$.model[0].toolCallId') AS call,json_extract(record,'$.model[0].content[0].name') AS tool,json_extract(record,'$.model[0].content[0].id') AS proposal FROM entries ORDER BY id").all();
  assert.equal(entries.filter(r=>r.kind==='pi.tool-result').length,6);
  assert.equal(entries.filter(r=>r.kind==='pi.tool-result'&&r.call==='call-7').length,0);
  assert.deepEqual({...entries.at(-1)},{kind:'pi.assistant',call:null,tool:'publication_commit',proposal:'call-7'},
   'The last Pi entry should be the outstanding publication tool call.');
 }finally{pi.close();}
 const resumed=processRun(true);
 assert.equal(resumed.status,0,[
  'Resume the same worker and finish handling the committed publication.',
  `Worker exit: ${resumed.status}; signal: ${resumed.signal}.`,
  resumed.error?.message,resumed.stderr,
  `Reproduce: ${reproduce}`,
 ].filter(Boolean).join('\n'));
 const result=JSON.parse(resumed.stdout.trim());assert.deepEqual(result,{run:run!,task,state:'finished',calls:9});
 const after=open();let supervisor:ReturnType<typeof dispatcher>|undefined;
 try{
  assert.equal(after.tasks.status(task).state,'finished');assert.equal(after.store.get(batch)!.state,'replied');
  const sessions=after.store.list('session',{parent:task});assert.equal(sessions.length,1);assert.equal(sessions[0].id,session!);
  const runners=after.store.list('runner',{parent:task});assert.equal(runners.length,1);assert.equal(runners[0].id,run!);assert.equal(runners[0].data.session,session!);assert.equal(runners[0].state,'finished');assert.equal(runners[0].data.owner,null);
  assert.deepEqual(after.store.list('publication',{parent:task}),[publication]);
  assert.deepEqual(after.page(x.m.index),page);assert.deepEqual(after.store.list('source'),sourceRecords);assert.deepEqual(after.store.receipt(session!,'call-7'),receipt);
  assert.equal(after.store.list('publication').length,1);assert.equal(after.store.list('task').length,1,'No replacement task.');assert.deepEqual(after.store.list('batch').map(r=>r.id),[batch],'No replacement or requeued report.');
  const results=after.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='tool_result' ORDER BY seq").all(task).map(r=>JSON.parse(String(r.data)));
  assert.deepEqual(results.map(r=>r.name),['batch_read','source_read','read','edit_prepare','draft_write','publication_review','publication_commit','item_confirm','task_finish']);
  assert.equal(results.filter(r=>r.call==='call-7').length,1);assert.ok(results.every(r=>r.isError===false));
  assert.equal(after.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='reply'").get(task)!.n,1);
  const usage=after.store.list('usage',{parent:task});assert.equal(usage.length,9);assert.ok(usage.every(u=>u.state==='known'&&u.data.amount===1));
  assert.equal(after.store.get(task)!.data.spent,9);assert.equal(after.store.get(`budget:${x.m.memoir}`)!.data.balance,balance!-2);
  assert.equal(after.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='interrupted_call_settled'").get(task)!.n,0,'No model request was lost at this tool-result checkpoint.');
  assert.equal(after.store.list('incident').length,0);assert.deepEqual(readdirSync(storage),[],'The ended session releases its durable file.');
  let launches=0;supervisor=dispatcher(after,undefined,async()=>{launches++;throw Error('Finished work must not run again.');},(_run,error)=>{throw error;});
  await supervisor.reconcile();await supervisor.idle();assert.equal(launches,0);
  const reads=after.store.reads,writes=after.store.writes;await new Promise(resolve=>setImmediate(resolve));
  assert.equal(after.store.reads,reads);assert.equal(after.store.writes,writes,'Idle recovery performs no work.');
 }finally{supervisor?.dispose();after.close();}
});
