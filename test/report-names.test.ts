import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store,row} from '../src/store.ts';
import {ModelInputWriter,modelInputEvent,validateModelInputs} from '../src/model-input.ts';
import {checkDatabase} from '../src/backup.ts';
import {asVersion2,convertVersion2} from './helpers.ts';
import {storedRow} from '../src/content.ts';

// A fictional database as written before #686, when the report scribe was
// the issue scribe. Opening it converts the stored names once.
test('opening a database from before #686 converts the issue names to report once',()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-report-names-')),file=join(dir,'test.sqlite');let s=new Store(file);
  try{
    const m='memoir_fict',lane=`issue:${m}`,at='2026-10-01T00:00:00.000Z';
    s.put(row('memoir',m,m,{name:'Fictional workshop',kind:'ordinary',guidance:'memoir_guid'}));
    s.put(row('memoir','memoir_guid','memoir_guid',{name:'Fictional workshop issue guidance',kind:'guidance'}));
    s.put(row('account',lane,m,{name:'issue',owner:false}));
    s.put(row('account','cred_reader',m,{name:'Fictional reader',owner:false}));
    s.put(row('batch','b-1',m,{kind:'issue',items:[{item:1,text:'The hours page disagrees with the notice.',pages:[]}],sources:[]},'cred_reader','','pending'));
    s.put(row('task','task_1',m,{role:'issue',batch:'b-1',required:['memoir_guid_index','sys_testing']},lane,'','running'));
    s.put(row('session','session_1',m,{role:'issue',entry:'sys_issue',task:'task_1'},lane,'task_1','active'));
    s.put(row('issue-dispatch','issue-dispatch:task_1',m,{batch:'b-1'},lane,'task_1'));
    s.put(row('unsent_items','unsent:session_1:'+m,m,{items:[{item:1,kind:'outcome',text:'Aligned the hours.',pages:[],added:at,issue:1,disposition:'handled'},
      {item:2,kind:'issue',text:'A separate concern.',pages:[],added:at}],sources:[]},lane,'session_1'));
    s.put(row('message','msg_1',m,{kind:'outcome',batch:'b-1',issue:{item:1,text:'The hours page disagrees with the notice.'},task:'task_1',disposition:'handled',
      sender:lane,recipient:`editor:${m}`},lane,'task_1','pending'));
    // Plain-English uses stay: page prose and a refusal detail.
    const page={id:'page_1',memoir:m,name:'oven',body:'An issue: the oven needs service. See issue:unknown.'};
    s.put(row('page','page_1',m,page));
    s.event(m,lane,'memoir','b-1','batch_sent',{batch:'b-1',kind:'issue',recipient:lane},at);
    s.event(m,'cred_reader','private','page_1','refused',{issue:'not_found'},at);
    s.db.prepare('INSERT INTO receipts(actor,key,input,output) VALUES(?,?,?,?)').run(lane,'k-1','{}','{}');
    asVersion2(s.db);s.db.prepare("DELETE FROM config WHERE key='report-names'").run();s.close();
    convertVersion2(file);

    s=new Store(file);
    const report=`report:${m}`;
    assert.equal(s.get(lane),undefined);assert.equal(s.get(report)!.data.name,'report');
    assert.equal(s.get('memoir_guid')!.data.name,'Fictional workshop report guidance');
    assert.equal(s.get('b-1')!.data.kind,'report');
    assert.deepEqual([s.get('task_1')!.actor,s.get('task_1')!.data.role,s.get('task_1')!.data.required],[report,'report',['memoir_guid_index','sys_testing']]);
    assert.deepEqual([s.get('session_1')!.actor,s.get('session_1')!.data.role,s.get('session_1')!.data.entry],[report,'report','sys_report']);
    assert.equal(s.get('issue-dispatch:task_1'),undefined);
    assert.deepEqual([s.get('report-dispatch:task_1')!.kind,s.get('report-dispatch:task_1')!.actor],['report-dispatch',report]);
    const items=s.get(`unsent:session_1:${m}`)!.data.items;
    assert.deepEqual([items[0].report,'issue' in items[0],items[1].kind],[1,false,'report']);
    const outcome=s.get('msg_1')!.data;
    assert.deepEqual([outcome.report,'issue' in outcome,outcome.sender,outcome.recipient],[{item:1,text:'The hours page disagrees with the notice.'},false,report,`editor:${m}`]);
    assert.deepEqual(s.get('page_1')!.data,page);
    const events=s.db.prepare('SELECT actor,data FROM events ORDER BY seq').all().map((e:any)=>[e.actor,JSON.parse(e.data)]);
    assert.deepEqual(events,[[report,{batch:'b-1',kind:'report',recipient:report}],['cred_reader',{issue:'not_found'}]]);
    assert.deepEqual(s.db.prepare('SELECT actor FROM receipts').all().map((r:any)=>r.actor),[report]);
    // Converted once, with the conversion to the content store.
    assert.ok(s.db.prepare("SELECT 1 FROM config WHERE key='report-names'").get());
    assert.throws(()=>convertVersion2(file),{code:'storage_change'});
  }finally{s.close();rmSync(dir,{recursive:true,force:true});}
});

test('a new database is never converted: an old name written later stays on reopening',()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-report-names-')),file=join(dir,'test.sqlite');let s=new Store(file);
  try{
    // Conversions belong to version 2 storage; this release's storage needs none.
    s.put(row('batch','b-2','memoir_fict',{kind:'issue',items:[],sources:[]}));s.close();
    s=new Store(file);assert.equal(s.get('b-2')!.data.kind,'issue');
  }finally{s.close();rmSync(dir,{recursive:true,force:true});}
});

test('an issue scribe\'s retained model input is re-addressed under report and still reads back exactly (#686)',()=>{
  // Synthetic historical actor FORMAT only; no native runtime or custody.
  const dir=mkdtempSync(join(tmpdir(),'memoir-report-model-format-')),path=join(dir,'format.sqlite'),f={store:new Store(path),path,dir},m='fictional-memoir',lane=`issue:${m}`,at='2026-10-01T00:00:00.000Z',task='task_old',session='session_old';
  let s:Store|undefined;
  try{
    // Before #686: the scribe's task, session and runner under the issue lane,
    // with model input written by the real writer at that actor.
    f.store.put(row('memoir',m,m,{kind:'ordinary',name:'Synthetic historical actor scope'}));
    f.store.put(row('account',lane,m,{name:'issue',owner:false}));
    f.store.put(row('task',task,m,{role:'issue'},lane,'','running'));
    f.store.put(row('session',session,m,{role:'issue',entry:'sys_issue',task},lane,task,'active'));
    const runs=['run_a','run_b'];
    for(const run of runs)f.store.put(row('runner',run,m,{task,session},lane,task,'running'));
    const outcome={role:'assistant',content:[{type:'toolCall',id:'t1',name:'outcome',arguments:{text:'Fixed.',issue:1,disposition:'handled'}}]};
    const dialogue=[{role:'system',content:'Investigate an issue.'},{role:'user',content:'Raise an issue: issue:'+m},outcome,
      {role:'toolResult',toolCallId:'t1',toolName:'outcome',content:[{type:'text',text:'{"item":1}'}],isError:false}];
    const sent:{run:string;messages:any[]}[]=[];
    for(const run of runs){
      const writer=new ModelInputWriter(f.store,{memoir:m,actor:lane,task,run,session});
      // A growing prefix, a repeat and a branch from a shared predecessor.
      for(const [i,messages] of [dialogue.slice(0,2),dialogue,dialogue,[...dialogue.slice(0,2),{role:'user',content:'Changed suffix'}]].entries()){
        writer.event({call:`${run}:${i+1}`,model:'fictional',provider:'fictional',messages},'memoir',at);sent.push({run,messages});
      }
    }
    validateModelInputs(f.store.db);
    const nodesBefore=f.store.list('model-input').length;
    asVersion2(f.store.db);f.store.db.prepare("DELETE FROM config WHERE key='report-names'").run();f.store.close();
    convertVersion2(f.path);

    s=new Store(f.path);
    const report=`report:${m}`,nodes=s.list('model-input');
    assert.equal(nodes.length,nodesBefore);assert.ok(nodes.every(n=>n.actor===report));
    validateModelInputs(s.db);
    const requests=s.db.prepare("SELECT * FROM events WHERE type='model_request' AND subject=? ORDER BY seq").all(task) as any[];
    assert.equal(requests.length,sent.length);
    for(const [i,e] of requests.entries()){
      assert.equal(e.actor,report);
      // The model's own words stay as recorded, including its old field names.
      assert.deepEqual(modelInputEvent(s.db,storedRow(s.db,e)),{call:`${sent[i].run}:${i%4+1}`,model:'fictional',provider:'fictional',messages:sent[i].messages});
    }
    s.close();s=undefined;
    assert.equal(checkDatabase(f.path).integrity,'ok');
  }finally{s?.close();rmSync(f.dir,{recursive:true,force:true});}
});
