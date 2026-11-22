import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine/core.ts';
import { MemoirError } from '../src/store.ts';
import { setup as legacySetup,prepare,worker,workshopMarkdown,seedRequires,source as admit,sendReport ,fixtureScribe} from './helpers.ts';
import {setupUnit} from './native-helpers.ts';
const setup=legacySetup;
const error=(code:string)=>(e:unknown)=>e instanceof MemoirError&&e.code===code;
test('contexts have separate reading credit; ordinary users cannot adopt scribe authority',()=>{
  const {e,m,a,s}=setupUnit();try{
    const fresh=e.contexts.open(a.token,'different-context');
    assert.throws(()=>e.read(fresh.token,m.index),error('system_preparation'));
    prepare(e,s.token,m.index);
    assert.throws(()=>e.draft(s.token,m.index,workshopMarkdown('Index','A changed introduction.'),'write'),error('write_authority'));
  }finally{e.close();}
});
test('publication is reviewed, atomic, durable and repeat-safe after lost acknowledgement',()=>{
  const {e,m,s,path}=setup();
  const source={source:admit(e,s.token,'Fictional owner statement','The autumn launch uses the Harbour Room.')};
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  e.draft(w.token,m.index,workshopMarkdown('Index',`The owner said the autumn launch uses the Harbour Room.[^1]\n\n[^1]: ${source.source} Owner statement.`),'draft');
  const review=e.review(w.token,'Save launch venue','Preserve the supplied owner statement.',[source.source],'review');
  const result=e.publish(w.token,review.token,'publish');
  assert.deepEqual(e.publish(w.token,review.token,'publish'),result);
  e.close();const resumed=new Engine(path,undefined,{unit:e.store.unit});
  try{
    assert.deepEqual(resumed.publish(w.token,review.token,'publish'),result);
    const read=resumed.read(s.token,m.index);assert.equal(read.status,'delivered');
    assert.match(read.markdown!,/Harbour Room/);assert.doesNotMatch(read.markdown!,/\[\^1\]:/);
    assert.equal(resumed.exportMemoir(s.token,m.memoir).publications.length,1);
  }finally{resumed.close();}
});
test('preparation order, canonical creation, optional doors and stale reading checks',()=>{
  const {e,m,s}=setup();try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    const p=e.draft(w.token,null,workshopMarkdown('Launch','The launch brings the finished prints together for exhibition.'),'new');
    e.draft(w.token,m.index,workshopMarkdown('Index',`This memoir concerns the workshop and its exhibitions.\n\n[[${p.page}]] explains launch arrangements.`),'parent');
    for(const target of [m.index,p.page])e.prepareEdit(w.token,target);
    const r=e.review(w.token,'Create launch area','A new subject needs a discoverable home.',[],'review');e.publish(w.token,r.token,'publish');
    assert.equal(e.read(s.token,p.page).status,'withheld');prepare(e,s.token,p.page);
    const w2=worker(e,m.memoir);prepare(e,w2.token,m.index);e.prepareEdit(w2.token,m.index);
    const w3=worker(e,m.memoir);prepare(e,w3.token,m.index);e.prepareEdit(w3.token,m.index);
    e.draft(w2.token,m.index,workshopMarkdown('Index',`This memoir concerns the workshop, exhibitions, and their evidence.\n\n[[${p.page}]] explains launch arrangements.`),'d');
    const r2=e.review(w2.token,'Clarify scope','Retain the existing subject.',[],'r');e.publish(w2.token,r2.token,'p');
    assert.throws(()=>e.draft(w3.token,m.index,workshopMarkdown('Index','An obsolete edit.'),'d'),error('read_before_write'));
  }finally{e.close();}
});
test('private editor records, source admission and search are audience constrained',()=>{
  const {e,m,a,s}=setupUnit();try{
    const ordinary=e.createAccount(m.memoir,'Colleague');const other=e.contexts.open(ordinary.token,'colleague');prepare(e,other.token,other.entry);
    const privateSource={source:admit(e,s.token,'Private assessment','Confidential supplier assessment.',m.editor)};
    assert.throws(()=>e.sourceRead(other.token,privateSource.source),error('unavailable'));
    assert.throws(()=>e.find(other.token,m.editor,'supplier'),error('unavailable'));
    assert.throws(()=>e.find(other.token,'missing','supplier'),error('unavailable'));
    const w=worker(e,m.memoir);assert.throws(()=>e.sourceRead(w.token,privateSource.source),error('unavailable'));
    const exported=JSON.stringify(e.exportMemoir(other.token,m.memoir));assert.doesNotMatch(exported,/Confidential/);
    const report=worker(e,m.memoir,undefined,'report');assert.deepEqual(report.required,[],'native report preparation uses companions, not auxiliary guidance memoirs');
  }finally{e.close();}
});
test('review tokens bind changes and current published base',()=>{
  const {e,m}=setup();try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    e.draft(w.token,m.index,workshopMarkdown('Index','The workshop retains its decisions and their evidence.'),'d');
    const r=e.review(w.token,'Clarify scope','Explain the stored decisions.',[],'r');
    e.draft(w.token,m.index,workshopMarkdown('Index','The workshop retains useful decisions and their evidence.'),'d2');
    assert.throws(()=>e.publish(w.token,r.token,'p'),error('stale_review'));
    assert.equal(e.store.list('publication').length,0);
  }finally{e.close();}
});
test('a denied launch leaves no partial budget allocation or batch assignment',()=>{
  const {e,m,s}=setupUnit();try{
    const req={request:sendReport(e,s.token,'Explain the workshop scope.').batch};
    const first=fixtureScribe(e,m.memoir,{assignment:'Investigate the scope.',batch:req.request},'one');
    assert.throws(()=>fixtureScribe(e,m.memoir,{assignment:'Duplicate investigation.',batch:req.request},'two'),error('batch_unavailable'));
    assert.equal(e.store.list('task').length,1);assert.equal(e.store.get(req.request)!.data.task,first.task);
  }finally{e.close();}
});
test('a competing commit invalidates review, and no ordinary draft can reparent an existing page',()=>{
 const {e,m}=setup();try{
 const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
 const p=e.draft(w.token,null,workshopMarkdown('Launch','The launch shows finished workshop prints.'),'new');
 e.draft(w.token,m.index,workshopMarkdown('Index',`This memory records workshop activity.\n\n[[${p.page}]] holds the exhibition.`),'root');
 for(const target of [m.index,p.page])e.prepareEdit(w.token,target);
 const r=e.review(w.token,'Create exhibition area','Provide its own context.',[],'review');e.publish(w.token,r.token,'publish');
 const a=worker(e,m.memoir),b=worker(e,m.memoir);prepare(e,a.token,m.index);e.prepareEdit(a.token,m.index);prepare(e,b.token,m.index);e.prepareEdit(b.token,m.index);
 e.draft(a.token,m.index,workshopMarkdown('Index',`This memoir records useful workshop knowledge.\n\n[[${p.page}]] holds the exhibition.`),'a');
 const ar=e.review(a.token,'Clarify root','Keep its existing navigation.',[],'ar');
 e.draft(b.token,m.index,workshopMarkdown('Index',`This memoir records workshop plans and findings.\n\n[[${p.page}]] holds the exhibition.`),'b');
 const br=e.review(b.token,'Clarify scope','Keep its existing navigation.',[],'br');e.publish(b.token,br.token,'bp');
 assert.throws(()=>e.publish(a.token,ar.token,'ap'),error('stale_review'));
 const c=worker(e,m.memoir);prepare(e,c.token,m.index);e.prepareEdit(c.token,m.index);
 const group=e.draft(c.token,null,workshopMarkdown('Projects',`This area holds workshop projects.\n\n[[${p.page}]] holds the exhibition.`),'group');
 e.draft(c.token,m.index,workshopMarkdown('Index',`This memory records workshop activity.\n\n[[${group.page}]] groups active work.`),'replace');
 prepare(e,c.token,p.page);for(const target of [m.index,group.page,p.page])e.prepareEdit(c.token,target);
 assert.throws(()=>e.review(c.token,'Group projects','Attempt a structural change.',[],'review'),error('reorganization_required'));
 }finally{e.close();}
});
