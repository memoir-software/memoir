/** Actual private CLI plus scripted sealed-worker effects, without providers. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {LocalProcessing} from '../src/local-processing.ts';
import {localAdmin} from '../src/local-admin.ts';
import {fixtureConfig,scriptedExecutor,type ScriptAction} from './fixtures/local-processing-script.ts';
import {prepare,pendingBatch} from './helpers.ts';
import {fixture,args,inspect,bytes,read,write,key} from './fixtures/unit-task-stop.ts';

const result=(context:any,name:string)=>JSON.parse(context.messages.findLast((m:any)=>m.role==='toolResult'&&m.toolName===name).content[0].text);
test('native CLI inspects and stops a real published then paused scribe without replaying its original',async t=>{
  const f=fixture(t,true),host=join(f.root,'host.sqlite'),credential=read(f.selected.connection).token;
  localAdmin(['unit-fund',f.directory,'100000','initial']);localAdmin(['host-resource',host,fixtureConfig.resource,'available']);
  const batch=inspect(f.directory,e=>{
    const s=e.contexts.open(credential,key());prepare(e,s.token,s.entry);prepare(e,s.token,f.selected.index);
    e.unsent.source(s.token,f.selected.memoir,{title:'Fictional supplier',content:'The workshop accepts deliveries until 17:00.'},key());
    e.unsent.add(s.token,f.selected.memoir,{kind:'report',text:'Retain the supplier closing time.'},key());return e.unsent.send(s.token,f.selected.memoir,key()).batches[0].batch;
  });
  const opening='This workshop record keeps practical instructions with the evidence supplied for them, so a later reader can distinguish a stated delivery deadline from an assumption. The current account leads, while earlier versions remain available for anyone investigating how it changed. A source reference identifies the statement supporting each operational detail; it does not make that detail more certain than the statement itself. This page provides a common starting point for the workshop’s contributions, and can acquire more specific branches when the knowledge supplied makes them useful.';
  let built=0,publishedBody='';
  const execute=scriptedExecutor({buildActions:(e,task)=>{
    const t=e.store.get(task)!;assert.equal(t.data.role,'report');assert.equal(t.data.batch,batch);built++;
    const b=e.store.get(t.data.batch)!,sources:string[]=b.data.sources,index=f.selected.index;
    publishedBody=opening+`\n\nThe supplier says the workshop accepts deliveries until 17:00.[^supplier]\n\n[^supplier]: ${sources[0]}`;
    const call=(name:string,arguments_:unknown):ScriptAction=>()=>({name,arguments:arguments_});
    return [call('read',{page:index}),call('batch_read',{}),...sources.map(source=>call('source_read',{source})),call('edit_prepare',{page:index}),
      call('draft_write',{page:index,markdown:`---\nrequires: []\n---\n# Index\n\n${publishedBody}`}),
      call('publication_review',{summary:'Retain closing time',explanation:'Save the fictional supplier statement.',sources}),
      c=>({name:'publication_commit',arguments:{token:result(c,'publication_review').token}}),
      call('curation_issue',{page:index,observation:'The supplier did not specify which days the delivery deadline applies.',outcome:'Retained the supplied deadline without inventing a schedule.',items:[1]}),
      call('task_finish',{outcome:'success',completion:'This step must never run.'})];
  }});
  const p=new LocalProcessing(f.directory,fixtureConfig,execute,{unitHostState:host}),put=p.engine.store.put.bind(p.engine.store);
  let pausedAtIssue=false;
  p.engine.store.put=r=>{put(r);if(r.kind==='curation-issue'&&(r.data as any).batch===batch){pausedAtIssue=true;p.engine.pauseProcessing();}};
  let task='',preserved:unknown,run='',issue:unknown,issueId='',durableFile='';
  try{
    const summary=await p.drain();assert.deepEqual(summary.errors,[]);assert.equal(built,1);assert.equal(pausedAtIssue,true);
    const original=p.engine.store.get(batch)!;task=original.data.task;assert.equal(original.state,'pending');assert.ok(task);
    assert.equal(p.engine.store.list('publication',{parent:task}).length,1);
    assert.equal(p.engine.store.get(f.selected.index)!.data.body,publishedBody);
    const sources=original.data.sources.map((id:string)=>p.engine.store.get(id)!);assert.equal(sources.length,2);
    const supplier=sources.find((s:any)=>s.data.description==='Fictional supplier'),testimony=sources.find((s:any)=>s.data.description.startsWith('AI testimony: report item 1 '));
    assert.ok(supplier);assert.equal(supplier.data.content,'The workshop accepts deliveries until 17:00.');
    assert.ok(testimony);assert.equal(testimony.data.content,'Retain the supplier closing time.');assert.notEqual(supplier.id,testimony.id);
    assert.deepEqual(p.engine.store.list('source').map(s=>s.id).sort(),sources.map((s:any)=>s.id).sort());
    assert.ok(p.engine.store.db.prepare('SELECT 1 FROM history_order WHERE memoir=?').get(f.selected.memoir));
    const runner=p.engine.store.list('runner',{parent:task})[0];run=runner.id;durableFile=runner.data.durable.file;assert.equal(runner.state,'paused');assert.ok(existsSync(durableFile));
    const issues=p.engine.store.list('curation-issue');assert.equal(issues.length,1);issue=issues[0];issueId=issues[0].id;
    assert.deepEqual({batch:issues[0].data.batch,task:issues[0].data.task,page:issues[0].parent,items:issues[0].data.items,observation:issues[0].data.observation,outcome:issues[0].data.outcome},
      {batch,task,page:f.selected.index,items:[1],observation:'The supplier did not specify which days the delivery deadline applies.',outcome:'Retained the supplied deadline without inventing a schedule.'});
    assert.equal(p.engine.store.get(task)!.data.completion,null);assert.ok(p.engine.store.list('usage',{parent:task}).length>0);
    preserved=['page','revision','source','publication','draft','unsent_items','curation-issue','budget','usage'].flatMap(kind=>p.engine.store.list(kind)).map(r=>JSON.stringify(r));
  }finally{p.engine.store.put=put;await p.close();}
  assert.equal(existsSync(join(f.directory,'processing-owner.json')),false);const peer=bytes(f.peer),trace:unknown[]=[];
  const cli=(...input:string[])=>{
    const r=spawnSync(process.execPath,['src/local-recovery.ts',...input],{encoding:'utf8',timeout:120_000});
    trace.push({input,status:r.status,signal:r.signal,stdout:r.stdout,stderr:r.stderr});write(join(f.root,'cli-trace.json'),trace);
    assert.equal(r.status,0,r.stderr);assert.equal((r.stdout+r.stderr).includes(credential),false);return JSON.parse(r.stdout);
  };
  assert.equal(cli('inspect','--unit',f.directory,task).task.id,task);
  const preview=cli('task-stop-preview','--unit',f.directory,task);assert.equal(preview.eligible,true);
  const input=args(f,task,preview.review),stopped=cli(...input);assert.equal(stopped.status,'stopped');assert.equal(stopped.completion,null);assert.deepEqual(stopped.answered,[batch]);
  assert.deepEqual(cli(...input),stopped);const after=cli('inspect','--unit',f.directory,task);assert.equal(after.task.state,'stopped');
  inspect(f.directory,e=>{
    assert.deepEqual(['page','revision','source','publication','draft','unsent_items','curation-issue','budget','usage'].flatMap(kind=>e.store.list(kind)).map(r=>JSON.stringify(r)),preserved);
    assert.deepEqual(e.store.get(issueId),issue);
    assert.equal(e.store.get(run)!.state,'stopped');assert.equal(Object.hasOwn(e.store.get(task)!.data,'reserved'),false);assert.equal(e.store.list('task-stop').length,1);
    const original=e.store.get(batch)!;assert.equal(original.state,'replied');assert.equal(original.data.reply.stopped,true);assert.equal(original.data.reply.task,task);
    assert.match(original.data.reply.text,/administrator stopped the task/);assert.equal(original.data.reply.text.includes(input[5]),false);
    assert.equal(pendingBatch(e,f.selected.memoir,'report'),undefined);
  });
  assert.equal(existsSync(durableFile),true,'the stopped conversation stays available until processor cleanup');
  assert.deepEqual(bytes(f.peer),peer);
  // A fresh foreground processor reconciles the terminal task and never runs it.
  const restarted=new LocalProcessing(f.directory,fixtureConfig,async()=>assert.fail('Stopped original must never run'),{unitHostState:host});
  try{assert.equal((await restarted.drain()).calls,0);assert.equal(restarted.engine.store.get(batch)!.data.reply.stopped,true);assert.equal(restarted.engine.store.list('task').length,1);}finally{await restarted.close();}
  assert.equal(existsSync(durableFile),false,'restart cleans the stopped conversation without replaying it');
  assert.equal(existsSync(join(f.directory,'processing-owner.json')),false);
});
