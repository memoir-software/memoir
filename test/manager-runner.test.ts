import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {loadSystem} from '../src/system.ts';
import {modelInputEvent} from '../src/model-input.ts';
import {workerTools} from '../src/runner.ts';
import {resolveHandle} from '../src/handles.ts';
import {setup,prepare,runWorker,dispatcher,type WorkerOptions} from './helpers.ts';
import {scripted,model,type Step} from './e2e-fixture.ts';
import {action,assignedWork,saveMemory,steps,type Story} from './manager-script.ts';
import type {Engine} from '../src/engine/core.ts';

const key=()=>crypto.randomUUID();
const notice='Please consider whether workshop orientation is clear.';
const decision='Redesign is deferred until more reader experience establishes what is unclear.';

function ownerNotice(e:Engine,token:string,memoir:string,index:string){
  prepare(e,token,index);
  e.unsent.add(token,memoir,{kind:'message',text:notice},key());
  e.unsent.send(token,memoir,key());
  const messages=e.store.list('message',{memoir,state:'pending'});
  assert.equal(messages.length,1);
  return messages[0].id;
}

function* considerNotice(e:Engine,task:string,original:string,save:boolean):Story{
  const {work,memory,messages}=yield* assignedWork(e,task);
  assert.equal(work.kind,'message');
  assert.equal(messages.length,1);
  assert.equal(resolveHandle(e.store,messages[0].id),original);
  assert.equal(messages[0].information,notice);
  yield action('editor_consider',{text:decision});
  if(save)yield* saveMemory(memory,decision,{title:'Fictional editor decision on workshop orientation',excerpt:decision});
  yield action('task_finish',{outcome:'success',completion:'Considered the question and recorded the result.'});
}

test('mock Pi editor pulls a real owner message, waits for private saving and keeps its transcript out of ordinary export',async()=>{
  const {e,m,s}=setup(undefined,{systemPages:loadSystem()});
  const original=ownerNotice(e,s.token,m.memoir,m.index),errors:unknown[]=[],turns={count:0};
  let editorRun='',editorTask='';
  const host=dispatcher(e,m.memoir,async task=>{
    const role=e.store.get(task)!.data.role;
    const checkFirst:Step=({startup})=>{
      assert.equal(startup.editor.incomingCount,1);
      assert.ok(!JSON.stringify(startup).includes(notice));
      return undefined;
    };
    const options:WorkerOptions={model,thinkingLevel:'medium',contextCeiling:100000,maxCalls:32,charge:()=>1,
      stream:scripted(e,task,{editor:()=>[checkFirst,...steps(considerNotice(e,task,original,true))],
        saveItem:item=>item.text===decision,recordIssue:()=>false},turns)};
    const result=await runWorker(e,task,options);
    assert.equal(result.state,'finished',JSON.stringify(e.store.list('incident')));
    if(role==='editor'){editorTask=task;editorRun=result.run;}
  },(_,error)=>errors.push(error));
  try{
    await host.reconcile();await host.idle();
    assert.deepEqual(errors,[]);assert.ok(editorRun);assert.ok(editorTask);
    const batches=e.store.list('batch',{memoir:m.editor});
    assert.equal(batches.length,1);
    const batch=batches[0],scribe=e.store.get(batch.data.task)!;
    assert.equal(batch.state,'replied');assert.equal(scribe.data.role,'report');assert.equal(scribe.state,'finished');
    assert.match(e.store.get(e.memoir(m.editor).data.index)!.data.body,/Redesign is deferred/);
    assert.equal(e.store.get(original)!.state,'read');
    const history=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type IN ('model_message','tool_result') ORDER BY seq").all(editorTask).map(r=>JSON.parse(String(r.data)));
    for(const name of ['editor_inbox','editor_message_read','editor_consider','source','contribute','send','wait']){
      assert.ok(history.some(r=>r.name===name&&!r.isError),name);
    }
    const events=e.store.db.prepare('SELECT audience FROM events WHERE subject=?').all(editorTask);
    assert.ok(events.length>0&&events.every(ev=>ev.audience==='private'));
    const ordinaryExport=JSON.stringify(e.exportMemoir(s.token,m.memoir));
    assert.doesNotMatch(ordinaryExport,/Redesign is deferred/);
    const evidence=process.env.MEMOIR_TEST_EVIDENCE;
    if(evidence){
      mkdirSync(evidence,{recursive:true});
      const first=e.store.db.prepare("SELECT * FROM events WHERE subject=? AND type='model_request' ORDER BY seq LIMIT 1").get(editorTask)!;
      const initial=modelInputEvent(e.store.db,{...first,data:JSON.parse(String(first.data))} as any).messages;
      const pages=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='page_delivered' ORDER BY seq").all(editorTask).map(r=>JSON.parse(String(r.data))).filter(r=>r.page.startsWith('sys_'));
      const catalogue=workerTools(undefined,'','editor').map(({name,description,parameters})=>({name,description,parameters}));
      writeFileSync(join(evidence,'editor-delivered.txt'),JSON.stringify(initial,null,2)+'\n\n'+pages.map(p=>p.markdown).join('\n\n'));
      writeFileSync(join(evidence,'editor-tool-catalogue.json'),JSON.stringify(catalogue,null,2));
      const database=join(evidence,editorRun+'.sqlite');e.store.db.exec("VACUUM INTO '"+database.replaceAll("'","''")+"'");
      writeFileSync(join(evidence,'mock-editor.json'),JSON.stringify({database,editorTask,editorRun,scribe:scribe.id,messages:history,events:e.store.db.prepare('SELECT * FROM events ORDER BY seq').all(),tasks:e.store.list('task')},null,2));
    }
  }finally{host.dispose();e.close();}
});

test('editor model startup names current intake and preparation without task-level funding fields',async()=>{
  const {e,m,s}=setup();
  try{
    const original=ownerNotice(e,s.token,m.memoir,m.index),editor=e.editor.launch(m.memoir,{},key());
    assert.ok(editor.task);
    const task=editor.task,checkFirst:Step=({startup})=>{
      assert.equal(startup.role,'editor');
      assert.equal(startup.editor.incomingCount,1);
      assert.ok(startup.required.includes(startup.index));
      assert.ok(startup.required.includes(startup.editor.editorMemory.index));
      for(const field of ['allowance','estimate','lastSession','reserved'])assert.ok(!Object.hasOwn(startup,field),field);
      return undefined;
    };
    const result=await runWorker(e,task,{model,thinkingLevel:'medium',maxCalls:16,contextCeiling:100000,charge:()=>1,
      stream:scripted(e,task,{editor:()=>[checkFirst,...steps(considerNotice(e,task,original,false))]},{count:0})});
    assert.equal(result.state,'finished',JSON.stringify(e.store.list('incident')));
    assert.equal(e.store.get(original)!.state,'read');
  }finally{e.close();}
});
