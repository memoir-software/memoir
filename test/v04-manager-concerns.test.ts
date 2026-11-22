import {ruleDocument} from '../src/editorial-rule-document.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import type {Engine} from '../src/engine/core.ts';
import {workerTools} from '../src/runner.ts';
import {prepare,sendReport,worker,takeIntake} from './helpers.ts';

const key=()=>crypto.randomUUID();
function fixture(){
  const path=join(mkdtempSync(join(tmpdir(),'memoir-v04-editor-')),'unit');
  const {engine:e,unit}=createUnitEngine(path,'Fictional workshop',key());
  const owner=e.createCredential(unit.memoir,'Fictional owner','owner');
  e.fund(unit.memoir,100000,key());
  const s=e.contexts.open(owner.token,key());prepare(e,s.token,s.entry);prepare(e,s.token,unit.ordinary.root);
  return {e,unit,s,path};
}
function start(e:Engine,task:string){
  const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);
  for(const page of s.required)prepare(e,s.token,page);
  return {...s,task};
}
test('one retained policy issue survives restart and replay, then joins threshold work with its original report',()=>{
 const f=fixture(),{unit,s,path}=f;let e=f.e;
 try{
  const complaint='The encyclopedic policy makes working notes harder to follow; a clearer explanation resolved this lookup.';
  const {batch}=sendReport(e,s.token,complaint),w=worker(e,unit.memoir,batch,'report');prepare(e,w.token,unit.ordinary.root);e.batches.read(w.token);
  const observation={page:unit.ordinary.root,observation:complaint,outcome:'Explained the route; retain the policy concern for editorial judgment.'},issueKey=key();
  const issued=e.batches.issue(w.token,observation,issueKey);assert.deepEqual(e.batches.issue(w.token,observation,issueKey),issued);
  e.batches.confirm(w.token,{item:1,result:'unchanged',reason:'The explanation resolved the lookup without a page change.'},key());
  e.close();e=openUnitEngine(path);const finishKey=key(),completion='Retained the policy concern as one editorial issue.';
  const finished=e.tasks.finish(w.token,'success',completion,finishKey);assert.deepEqual(e.tasks.finish(w.token,'success',completion,finishKey),finished);
  assert.equal(e.store.list('curation-issue').length,1);assert.equal(e.store.list('message').filter(m=>m.data.kind==='outcome').length,0);
  assert.equal(e.batches.wait(s.token,batch).progress,'completed');const writes=e.store.writes;assert.equal(e.editor.launch(unit.memoir,{},key()).status,'no_qualifying_activity');assert.equal(e.store.writes,writes);
  for(const text of ['A second reader found the route hard to use.','A third reader found the explanation useful.']){
   const next=sendReport(e,s.token,text),report=worker(e,unit.memoir,next.batch,'report');prepare(e,report.token,unit.ordinary.root);e.batches.read(report.token);e.batches.issue(report.token,{page:unit.ordinary.root,observation:text,outcome:'Retained the experience.'},key());
   e.batches.confirm(report.token,{item:e.store.get(next.batch)!.data.items[0].item,result:'unchanged',reason:'Retained the experience.'},key());e.tasks.finish(report.token,'success','Recorded.',key());
  }
  const editor=start(e,e.editor.launch(unit.memoir,{},key()).task!);assert.throws(()=>e.editor.consider(editor.token,'Premature.',key()),{code:'editor_issue_unread'});
  const work=e.editor.attention(editor.token).work!;assert.equal(work.issues!.length,3);for(const id of work.issues!){const item=e.batches.issueRead(editor.token,id,0,16000);if(id===issued.issue)assert.ok(JSON.stringify(item).includes(complaint));}
  e.editor.consider(editor.token,'Keep the three experiences available without assuming they prove a failed policy.',key());e.tasks.finish(editor.token,'success','Considered the evidence.',key());assert.equal(e.editor.eligibility(unit.memoir).eligible,false);assert.equal(e.store.list('curation-issue',{state:'considered'}).length,3);
 }finally{e.close();}
});

test('native editor saving uses ordinary private preparation and receives its real published batch reply',async()=>{
  const {e,unit,s}=fixture();try{
    e.unsent.add(s.token,unit.memoir,{kind:'message',text:'Retain useful navigation findings privately.'},key());e.unsent.send(s.token,unit.memoir,key());
    const editor=start(e,e.editor.launch(unit.memoir,{},key()).task!);takeIntake(e,editor.token);
    const finding='I am watching whether deadline readers miss an exception; one reported detour is not measured readership.';
    e.unsent.source(editor.token,unit.editor.scope,{title:'Fictional editor observation',content:finding},key());
    e.unsent.add(editor.token,unit.editor.scope,{kind:'report',text:finding},key());
    const batch=(e.unsent.sendNow(editor.token,key()) as any).batches[0].batch as string;
    const w=worker(e,unit.editor.scope,batch),tools=workerTools(e,w.token,'report');
    const common=e.read(w.token,'sys_draft-format');assert.equal(common.status,'delivered');
    const text=(common as {markdown:string}).markdown;
    assert.match(text,/Private editor memory follows the same preparation and publication rules/);
    assert.ok(tools.some(t=>t.name==='edit_prepare'));
    assert.equal(e.read(w.token,'sys_editor-memory-writing').status,'delivered');
    prepare(e,w.token,unit.editor.root);e.batches.read(w.token);
    const sources=e.store.get(batch)!.data.sources as string[];for(const source of sources)e.sourceRead(w.token,source);
    e.prepareEdit(w.token,unit.editor.root);
    const page=unit.editor.root;e.draft(w.token,page,'---\nrequires: []\n---\n# Index\n\n'+'The editor retains its navigation judgments so future tasks can distinguish a reported reader difficulty from measured evidence about the whole memoir. A single detour can justify a useful local explanation without establishing how every reader behaves. This private record keeps the observation, its uncertainty and the condition that could reopen the choice together, so another session can continue the investigation without reconstructing the earlier conversation. The note below therefore records what was witnessed and what remains unknown, while the ordinary memoir keeps the practical guidance itself.'+'\n\n'+finding+'[^finding]\n\n[^finding]: '+sources[0],key());
    prepare(e,w.token,'sys_publish');
    e.publish(w.token,e.review(w.token,'Retain navigation understanding','Scripted private saving with ordinary current edit preparation.',sources,key()).token,key());
    e.batches.confirm(w.token,{item:1,result:'saved',pages:[page]},key());e.tasks.finish(w.token,'success','Saved the observation privately.',key());
    prepare(e,editor.token,unit.editor.root);
    assert.throws(()=>e.tasks.finish(editor.token,'success','Finish before receiving saving.',key()),{code:'editor_saving_result_unread'});
    const reply=await e.tasks.childWait(editor.token,batch);assert.equal(reply.progress,'completed');
    assert.ok(e.store.get(batch)!.data.received);assert.equal(e.tasks.finish(editor.token,'success','Received the private saving reply.',key()).status,'finished');
    assert.equal(e.store.list('companion').length,0);assert.ok(e.store.list('edit-preparation',{memoir:unit.editor.scope}).length>0);
    assert.match(e.store.get(page)!.data.body,/one reported detour is not measured readership/);
  }finally{e.close();}
});

test('unit scribes receive scoped exceptions and result duties without imposing them on ordinary reading',()=>{
  const {e,unit,s}=fixture();try{
    const ordinary=e.preparationStatus(s.token,unit.ordinary.root).map(p=>p.id);
    assert.ok(!ordinary.includes('sys_draft-format')&&!ordinary.includes('sys_reorganization'));
    for(const role of ['report','editor'] as const){
      const fixtureEdit2=fixtureEditor(e,e.session(s.token).memoir,'Inspect this fictional editorial scope.',[],key());
      const w=role==='report'?worker(e,unit.memoir,undefined,'report'):start(e,fixtureEdit2.task!);
      const path=e.preparationStatus(w.token,w.entry);assert.ok(path.some(p=>p.id==='sys_draft-format'&&p.delivered));
      const delivered=(page:string)=>{const r=e.read(w.token,page);assert.equal(r.status,'delivered');return (r as {markdown:string}).markdown;};
      const common=delivered('sys_draft-format');
      assert.match(common,/doors and recommendations do not extend their scope/);
      assert.match(common,/other inherited guidance still applies/);
      assert.match(common,/Ordinary pages must explain their meaning and navigation without editorial rules/);
      if(role==='report'){
        const report=delivered('sys_report');assert.match(report,/issues/);assert.match(report,/positive feedback/);
      }else{
        const checks=delivered('sys_reorganization-work');assert.match(checks,/guidance|rules/);assert.match(checks,/preserv/);assert.match(checks,/descendant/);
        const schema=workerTools(e,w.token,'editor').find(t=>t.name==='reorganization_check')!.parameters as any;
        assert.deepEqual(Object.keys(schema.properties.checks.properties).sort(),['connections','original','preservation']);
      }
    }
  }finally{e.close();}
});

// Host-only fixture for role teaching delivery; this does not approve a structural stage.
test('unit reviewer receives frozen companion policy duties through the existing preservation verdict',()=>{
  const {e,unit,s}=fixture();try{
    const reviewer=e.contexts.newSession(e.session(s.token).actor,unit.memoir,'reviewer',null,key());
    prepare(e,reviewer.token,reviewer.entry);
    const result=e.read(reviewer.token,'sys_reviewer');assert.equal(result.status,'delivered');
    const teaching=(result as {markdown:string}).markdown;
    assert.match(teaching,/whole `review_stage` packet/);
    assert.match(teaching,/frozen `companions`/);
    assert.match(teaching,/guidance gained or lost by every affected descendant, even if its prose stays the same/);
    assert.match(teaching,/`authority` records the writer’s policy role/);
    assert.match(teaching,/Check each exclusion against authorized owner wording/);
    assert.match(teaching,/preserves purpose and scope/);
    assert.match(teaching,/intentional policy change needs an explicit editorial decision/);
    assert.match(teaching,/concrete corrections/);
    const schema=workerTools(e,reviewer.token,'reviewer').find(t=>t.name==='review_verdict')!.parameters as any;
    assert.deepEqual(Object.keys(schema.properties).sort(),['approved','findings','review']);
    assert.deepEqual(Object.keys(schema.properties.findings.properties).sort(),['connections','original','preservation']);
  }finally{e.close();}
});
