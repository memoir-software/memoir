import test from 'node:test';
import assert from 'node:assert/strict';
import {setupUnit,prepare} from './native-helpers.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import {fixtureScribe} from '../tools/fixture-scribe.ts';
import {workerTools} from '../src/runner.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {handleFor} from '../src/handles.ts';
import {row,id} from '../src/store.ts';
const key=()=>crypto.randomUUID();
const checks={original:'Checked the retained workshop record.',preservation:'Kept observations and qualifications.',connections:'The index still introduces the equipment record.'};
const lead='The workshop keeps equipment observations together so volunteers can prepare shared sessions from a common record. A dated measurement describes the conditions at the time of a check, while operating permission depends on the separate restrictions stated by the handbook. Readers need both pieces to avoid mistaking a good result for permission to use equipment awaiting repair. The pages below introduce the practical checks and retain their history, allowing later volunteers to compare observations without losing the conditions under which each was recorded.';
function start(e:any,task:string){const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);return {...s,task};}

test('one contribute command carries optional item hints, testimony and sources',()=>{
 const {e,m,s,a}=setupUnit();try{
  const bridge=new MemoryBridge(e,a.token),names=bridge.list().map(t=>t.name);
  assert.ok(names.includes('contribute'));assert.ok(!names.includes('report'));assert.ok(!names.includes('memory'));
  prepare(e,s.token,m.index);
  e.unsent.add(s.token,m.memoir,{kind:'report',text:'I observed twelve litres per minute.',pages:['index']},key());
  e.unsent.add(s.token,m.memoir,{kind:'report',text:'The comparison table helped.'},key());
  e.unsent.source(s.token,m.memoir,{title:'Workshop inspection, excerpt',content:'Measured twelve litres per minute. […] Do not operate until the split hose is replaced.'},key());
  const b=e.unsent.send(s.token,m.memoir,key());assert.equal(b.batches.length,1);
  const batch=e.store.get(b.batches[0].batch)!;assert.deepEqual(batch.data.items.map((i:any)=>i.kind),['report','report']);
  assert.equal(batch.data.items[0].pages.length,1);assert.equal(batch.data.items[1].pages.length,0);assert.equal(batch.data.sources.length,3);
  assert.throws(()=>e.unsent.add(s.token,m.memoir,{kind:'memory' as any,text:'Removed kind.'},key()),{code:'message_kind'});
  const w=start(e,e.tasks.launchBatch(batch.id,key()).task),tools=workerTools(e,w.token,'report');
  assert.ok(tools.some(t=>t.name==='edit_prepare'));
  for(const name of ['memory','companion_write','companion_draft_read','companion_revert'])assert.ok(!tools.some(t=>t.name===name),name);
 }finally{e.close();}
});

test('known private record references refuse before contribution or outward review effects',()=>{
 const {e,m,s,unit}=setupUnit();try{
  prepare(e,s.token,m.index);prepare(e,s.token,unit.editor.root);
  const w=start(e,fixtureEditor(e,m.memoir).task);
  const source=e.admitSource(m.editor,e.session(w.token).actor,'Private fictional reasoning','The editor is watching a possible route problem.');
  const publication=id('pub');e.store.put(row('publication',publication,m.editor,{explanation:'Private fixture publication.'}));
  const revision=e.store.list('revision',{parent:unit.editor.root})[0].id;
  const refs=[source,handleFor(e.store,'s',source),handleFor(e.store,'e',publication),handleFor(e.store,'r',revision),handleFor(e.store,'v',e.page(unit.editor.root).revision),handleFor(e.store,'t',w.task)];
  const before={sources:e.store.list('source').length,reviews:e.store.list('review').length};
  for(const ref of refs){
   assert.throws(()=>e.unsent.add(w.token,m.memoir,{kind:'report',text:`My reason is in ${ref}.`},key()),{code:'private_reference'});
   assert.throws(()=>e.unsent.source(s.token,m.memoir,{title:'Original',content:`See ${ref}.`},key()),{code:'private_reference'});
   assert.throws(()=>e.reorganizationCheck(w.token,{...checks,original:`See ${ref}.`},key()),{code:'private_reference'});
   assert.throws(()=>e.review(w.token,'Ordinary repair',`See ${ref}.`,[],key()),{code:'private_reference'});
  }
  assert.equal(e.unsent.list(w.token,m.memoir).items.length,0);assert.equal(e.unsent.list(s.token,m.memoir).sources.length,0);
  assert.equal(e.store.list('source').length,before.sources);assert.equal(e.store.list('review').length,before.reviews);
  e.unsent.add(w.token,m.editor,{kind:'report',text:`Private reasoning remains at ${refs[0]}.`},key());
  const remote=`remote/${refs[1]}`;assert.doesNotThrow(()=>e.unsent.add(w.token,m.memoir,{kind:'report',text:`Remote reference ${remote}.`},key()));e.unsent.remove(w.token,m.memoir,{item:1},key());
  const ordinary='The public index route was hard to find; the comparison table helped. Unknown example s-abcdef is not a proven private reference.';
  e.unsent.add(w.token,m.memoir,{kind:'report',text:ordinary},key());
  assert.equal(e.unsent.list(w.token,m.memoir).items[0].text,ordinary);
  const member=e.createCredential(m.memoir,'Ordinary contributor'),outside=e.contexts.open(member.token,key());prepare(e,outside.token,outside.entry);prepare(e,outside.token,m.index);
  for(const ref of [refs[1],'s-abcdef',refs[5],'t-abcdef'])
    assert.doesNotThrow(()=>e.unsent.add(outside.token,m.memoir,{kind:'report',text:`Unverified example ${ref}.`},key()));
 }finally{e.close();}
});

test('private scratchpad survives handoff but explicit intent alone reaches review, history and export',()=>{
 const {e,m,unit}=setupUnit();try{
  const w=start(e,fixtureEditor(e,m.memoir).task),secret='PRIVATE WORKING REASON: inspect the editor decision again.';
  e.tasks.scratchpad(w.token,secret,key());e.tasks.handoff(w.token,'Continue the ordinary introduction.',key());
  const next=start(e,w.task);assert.equal(e.store.get(w.task)!.data.scratchpad,secret);
  prepare(e,next.token,m.index);prepare(e,next.token,unit.editor.root);
  e.reorganizationCheck(next.token,checks,key());e.reorganizationProtect(next.token,[m.index],false,key());e.prepareEdit(next.token,m.index);
  assert.throws(()=>e.draft(next.token,m.index,'Old string policy' as any,key(),'editorial-rules'),{code:'editorial_rules_structure'});
  e.draft(next.token,m.index,`---\nrequires: []\n---\n# Index\n\n${lead}`,key());
  const intent='Help volunteers distinguish measurements from operating permission in the workshop index. Success means the introduction explains both before readers open the detailed checks.';
  const r=e.review(next.token,'Orient workshop readers',intent,[],key()),v=start(e,r.reviewers![0]),packet=e.reviewStage(v.token);
  assert.ok('writerNotes' in packet);assert.equal(packet.writerNotes,intent);assert.ok(!JSON.stringify(packet).includes(secret));
  const read=(version:'old'|'proposed',page:string)=>{const p=e.reviewPage(v.token,version,page);if(p.status==='withheld'){for(const d of p.missing!)read(version,d.id);e.reviewPage(v.token,version,page);}};
  for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);
  e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Verified the introduction.',key());
  const publication=e.publish(next.token,r.token,key());
  const stored=e.store.list('publication',{parent:w.task})[0];assert.equal(stored.data.plan,intent);assert.ok(!Object.hasOwn(stored.data,'scratchpad'));
  assert.ok(!JSON.stringify(publication).includes(secret));assert.equal(e.store.get(w.task)!.data.scratchpad,secret);
  const member=e.createCredential(m.memoir,'Reader'),outside=e.contexts.open(member.token,key());prepare(e,outside.token,outside.entry);prepare(e,outside.token,m.index);
  assert.ok(!JSON.stringify(e.exportForAccount(member.token,m.memoir)).includes(secret));
  assert.throws(()=>e.tasks.inspect(outside.token,w.task,false),{code:'unavailable'});
 }finally{e.close();}
});

test('outward review changes preserve disjoint publication, overlap refusal, exact-passage rebase and protection',()=>{
 const {e,m}=setupUnit();try{
  const writer=()=>start(e,fixtureScribe(e,m.memoir,{assignment:'Maintain fictional observations.'}).task);
  const seed=writer();prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
  const child=e.draft(seed.token,null,`---\nrequires: []\n---\n# Checks\n\n${lead}\n\nThe check was recorded on Monday.`,key()).page;
  const second=e.draft(seed.token,null,`---\nrequires: []\n---\n# Deliveries\n\n${lead}\n\nDeliveries were recorded on Monday.`,key()).page;
  e.draft(seed.token,m.index,`---\nrequires: []\n---\n# Index\n\n${lead}\n\nThe workshop opens at nine.\n\nDeliveries arrive on Tuesday.\n\n[[${child}]] provides dated checks.\n\n[[${second}]] provides delivery observations.`,key());
  for(const p of [m.index,child,second])e.prepareEdit(seed.token,p);
  e.publish(seed.token,e.review(seed.token,'Seed','Set up fictional observations.',[],key()).token,key());e.tasks.finish(seed.token,'success','Seeded.',key());
  const edit=(w:ReturnType<typeof writer>,page:string,old:string,next:string)=>{prepare(e,w.token,page);e.prepareEdit(w.token,page);e.draftEdit(w.token,page,undefined,[{old,new:next}],key());};
  const a=writer(),b=writer();edit(a,child,'recorded on Monday.','recorded on Wednesday.');edit(b,second,'recorded on Monday.','recorded on Thursday.');
  const ar=e.review(a.token,'Opening','Update the opening observation.',[],key()),br=e.review(b.token,'Check','Update the check date.',[],key());
  e.publish(b.token,br.token,key());assert.equal(e.publish(a.token,ar.token,key()).status,'published','disjoint writes do not acquire a global lock');
  const c=writer(),d=writer();edit(c,m.index,'opens at nine.','opens at eleven.');edit(d,m.index,'arrive on Tuesday.','arrive on Friday.');
  const cr=e.review(c.token,'Opening','Update the opening observation.',[],key()),dr=e.review(d.token,'Delivery','Update the delivery observation.',[],key());
  e.publish(c.token,cr.token,key());assert.throws(()=>e.publish(d.token,dr.token,key()),{code:'stale_review'});
  prepare(e,d.token,m.index);e.prepareEdit(d.token,m.index);
  const rebased=e.review(d.token,'Delivery','Retain the concurrent opening update.',[],key());assert.ok(rebased.rebased);
  e.publish(d.token,rebased.token,key());assert.match(e.page(m.index).body,/eleven[\s\S]*Friday/);
  const x=writer(),y=writer();edit(x,m.index,'opens at eleven.','opens at noon.');edit(y,m.index,'opens at eleven.','opens at eight.');
  e.publish(x.token,e.review(x.token,'Opening','Record noon.',[],key()).token,key());prepare(e,y.token,m.index);e.prepareEdit(y.token,m.index);
  assert.throws(()=>e.review(y.token,'Opening','Conflicting update.',[],key()),{code:'draft_base_changed'});
  const editor=start(e,fixtureEditor(e,m.memoir).task);prepare(e,editor.token,child);e.reorganizationCheck(editor.token,checks,key());e.reorganizationProtect(editor.token,[child],false,key());
  const blocked=writer();prepare(e,blocked.token,child);e.prepareEdit(blocked.token,child);
  assert.throws(()=>e.draftEdit(blocked.token,child,undefined,[{old:'Wednesday.',new:'Thursday.'}],key()),{code:'under_maintenance'});
 }finally{e.close();}
});
