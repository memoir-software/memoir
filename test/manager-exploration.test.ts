import {DatabaseSync,backup as sqliteBackup} from 'node:sqlite';
import {chmodSync} from 'node:fs';
import {checkUnitDatabase} from '../src/unit-backup.ts';
import {checkDatabase} from '../src/backup.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {row,id} from '../src/store.ts';
import {type Page,contentRevision} from '../src/pages.ts';
import {setup,prepare,worker,markdown,commissioned,attachFixtureResources} from './helpers.ts';
import {workerTools} from '../src/runner.ts';
import {backupInstance,restoreInstance,authorizeRestoredInstance} from '../src/backup.ts';
import {join} from 'node:path';
const key=()=>crypto.randomUUID();
// Host observation of fresh fictional state, not an ordinary account inspection.
const retainedNotices=(e:Engine,owner:string)=>{const notices=e.store.list('message').filter(r=>r.data.kind==='execution-failure');for(const notice of notices)assert.equal(notice.data.recipient,owner);return notices;};
function activeEditor(f:ReturnType<typeof setup>){
 const {e,m,s}=f;prepare(e,s.token,m.index);
 e.unsent.add(s.token,m.memoir,{kind:'message',text:'Investigate the workshop route and preserve its useful memory.'},key());e.unsent.send(s.token,m.memoir,key());
 const launched=e.editor.launch(m.memoir,{},key());assert.ok(launched.task);
 const started=e.tasks.start(launched.task,key(),key());prepare(e,started.token,started.entry);for(const page of started.required)prepare(e,started.token,page);
 const work=e.editor.attention(started.token).work!;assert.equal(work.kind,'message');assert.equal(e.store.get(work.id)!.actor,f.a.account);assert.equal(e.store.get(work.id)!.data.claim,launched.task);
 assert.ok(started.required.includes(m.index));assert.ok(started.required.includes(f.unit.editor.root));assert.equal(e.store.get(launched.task)!.state,'running');
 assert.equal(e.editor.explore(started.token).target.page,m.index);e.funding.beforeCall(launched.task);
 return {...started,task:launched.task};
}
const opening='The workshop keeps practical guidance so volunteers can understand a procedure before deciding which details they need. Each page explains its purpose, separates the general approach from the particular example, and preserves useful context for people arriving with different questions. Related subjects stay connected through introductions that explain why a reader might follow them. The structure can change as experience accumulates, but a proposed arrangement remains separate from the published account until it has been checked. Readers should be able to distinguish that proposal from the guidance already available to everyone.';
function nativeChildren(f:ReturnType<typeof setup>){
 const {e,m}=f,w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
 const shipping=e.draft(w.token,null,markdown('Shipping',opening+'\n\nShipping explains how volunteers prepare outgoing materials.'),key()).page;
 const returns=e.draft(w.token,null,markdown('Returns',opening+'\n\nReturns explains how volunteers inspect materials brought back.'),key()).page;
 e.draft(w.token,m.index,markdown('Index',opening+'\n\n[[shipping]] explains outgoing materials.\n\n[[returns]] explains returned materials.'),key());
 for(const page of [m.index,shipping,returns])e.prepareEdit(w.token,page);
 e.publish(w.token,e.review(w.token,'Introduce workshop procedures','Keep the two fictional procedures discoverable from the index.',[],key()).token,key());e.tasks.finish(w.token,'success','Saved procedure routes.',key());
 return {shipping,returns};
}
function child(e:Engine,memoir:string,parent:string,title:string){const p:Page={id:id('p'),memoir,title,name:title.toLowerCase(),parent,requires:[],links:[],body:'This page explains a useful workshop procedure.',updated:e.now(),revision:''};p.revision=contentRevision(p);e.store.put(row('page',p.id,memoir,p));const r=e.store.get<Page>(parent)!;r.data.links.push({target:p.id,door:false});r.data.body+=`\n\n[[${p.id}]]`;r.data.revision=contentRevision(r.data);e.store.put(r);return p.id;}

test('exploration zooms through valid local children and paginates without popularity ranking',()=>{
 const f=setup(),{e,m,s}=f;try{
 const shipping=child(e,m.memoir,m.index,'Shipping'),returns=child(e,m.memoir,shipping,'Returns');child(e,m.memoir,m.index,'Painting');
 const mgr=activeEditor(f),first=e.editor.explore(mgr.token,{limit:1});assert.ok(first.next);const second=e.editor.explore(mgr.token,{after:first.next!,limit:1});assert.equal(second.next,null);assert.notEqual(first.pages[0].page,second.pages[0].page);
 const zoom=e.editor.explore(mgr.token,{page:shipping});assert.equal(zoom.target.parent,m.index);assert.deepEqual(zoom.pages.map(p=>p.page),[returns]);assert.equal(zoom.readingCredit,false);
 assert.equal(e.store.db.prepare('SELECT * FROM credits WHERE session=? AND page=?').get(mgr.session,shipping),undefined);
 assert.equal(e.editor.explore(s.token).target.page,m.index);const independent=setup(),other=independent.m;independent.e.close();assert.throws(()=>e.editor.explore(mgr.token,{page:other.index}),{code:'unavailable'});
 assert.equal(workerTools(e,mgr.token,'editor').some(t=>t.name==='editor_health'),false);
 }finally{e.close();}
});

test('daily counts separate deliveries and context-days, internal work and unmeasured history',()=>{
 const f=setup(),{e,m,a,s}=f;try{
 const shipping=child(e,m.memoir,m.index,'Shipping');prepare(e,s.token,shipping);e.read(s.token,shipping);
 const second=e.contexts.open(a.token,'second');prepare(e,second.token,second.entry);prepare(e,second.token,shipping);
 const w=worker(e,m.memoir);prepare(e,w.token,shipping);
 const mgr=activeEditor(f),usage=e.editor.pageUsage(mgr.token,shipping);
 assert.equal(usage.totals.externalReads,3);assert.equal(usage.totals.externalContextDays,2);assert.equal(usage.totals.internalReads,1);assert.equal(usage.totals.internalContextDays,1);assert.equal(usage.readIntentRecorded,false);assert.ok(usage.coverageSince);
 assert.equal(usage.days.length,1);assert.throws(()=>e.editor.pageUsage(mgr.token,shipping,91),{code:'usage_window'});
 const before=e.store.writes;e.editor.explore(mgr.token);e.editor.pageUsage(mgr.token,shipping);assert.equal(e.store.writes,before);
 e.store.db.prepare('DELETE FROM config WHERE key=?').run(`usage-since:${m.memoir}`);assert.equal(e.editor.explore(mgr.token).coverageSince,null);
 }finally{e.close();}
});

test('usage survives native reopening and an exact raw snapshot without authorizing copied work',async()=>{
 const now='2026-10-21T12:00:00.000Z',f=setup(()=>now);let e=f.e;try{
 prepare(e,f.s.token,f.m.index);const mgr=activeEditor(f),before=e.editor.pageUsage(mgr.token,f.m.index);e.close();e=new Engine(f.path,()=>now,{unit:f.unit});assert.deepEqual(e.editor.pageUsage(mgr.token,f.m.index),before);
 const target=join(f.root,'usage.sqlite');await sqliteBackup(e.store.db,target);chmodSync(target,0o600);
 const raw=new DatabaseSync(target,{readOnly:true});try{
  assert.ok(Number(raw.prepare("SELECT count(*) n FROM records WHERE kind='page-day'").get()!.n)>0);
 }finally{raw.close();}
 assert.equal(checkUnitDatabase(target).integrity,'ok');assert.equal(checkUnitDatabase(target).activation,'not-authorized');
 // Byte-preserved raw state is not a native restore admission or worker replay.


 }finally{e.close();}
});

test('new page publication increments daily edits but no-change completion does not',()=>{
 const f=setup(),{e,m}=f;try{
 const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',opening+'\n\nWorkshop hours are retained for later planning.'),key());const review=e.review(w.token,'Hours','Fictional change.',[],key());e.publish(w.token,review.token,key());e.tasks.finish(w.token,'success','Saved.',key());
 const other=worker(e,m.memoir);e.tasks.finish(other.token,'success','Already represented.',key());
 const mgr=activeEditor(f);assert.equal(e.editor.pageUsage(mgr.token,m.index).totals.edits,1);
 }finally{e.close();}
});

test('exploration query uses direct-child and page/day indexes without graph or event scans',async()=>{
 const f=setup(),{e,m}=f;try{
 for(let i=0;i<250;i++)child(e,m.memoir,m.index,`Page-${i}`);const mgr=activeEditor(f);
 const plans=e.store.db.prepare("EXPLAIN QUERY PLAN SELECT id,json_extract(data,'$.title') FROM records WHERE kind='page' AND state='active' AND memoir=? AND json_extract(data,'$.parent')=? AND id>? ORDER BY id LIMIT ?").all(m.memoir,m.index,'',21);
 assert.ok(JSON.stringify(plans).includes('records_page_parent'));assert.equal(JSON.stringify(plans).includes('TEMP B-TREE'),false);
 const explore=workerTools(e,mgr.token,'editor').find(tool=>tool.name==='editor_explore')!,builds=e.graphBuilds;
 const original=e.store.list.bind(e.store);e.store.list=((kind:any,filters:any)=>{assert.notEqual(kind,'page');return original(kind,filters);}) as typeof e.store.list;
 assert.equal(e.editor.explore(mgr.token,{limit:20}).pages.length,20);
 const result=await explore.execute(key(),{page:'index',reference:'page-1',limit:20});
 const named=JSON.parse((result.content[0] as {text:string}).text);
 assert.equal(named.target.page,'index');assert.equal(named.pages.length,20);
 assert.equal(e.graphBuilds,builds);
 const usagePlan=e.store.db.prepare("EXPLAIN QUERY PLAN SELECT data FROM records WHERE kind='page-day' AND parent=? AND state>=? AND state<=? ORDER BY state").all(m.index,'2026-01-01','2026-01-30');assert.ok(JSON.stringify(usagePlan).includes('records_parent'));
 }finally{e.close();}
});

test('published invariant failure creates persistent instance halt and owner visibility, not editor work',()=>{
 const f=setup(),independent=setup();let e=f.e;try{
 const mgr=activeEditor(f),original=e.store.get<Page>(f.m.index)!;
 e.unsent.add(f.s.token,f.m.memoir,{kind:'message',text:'Also investigate how the workshop routes serve new volunteers.'},key());e.unsent.send(f.s.token,f.m.memoir,key());
 assert.equal(e.editor.candidates(f.m.memoir).length,1,'A second real trigger would qualify without the halt.');
 const work=()=>({tasks:e.store.list('task'),cycles:e.store.list('editor-cycle')}),before=work();
 const p=structuredClone(original);p.data.parent='missing';e.store.put(p);
 const result=e.auditIntegrity(f.m.memoir,{limit:1});assert.equal(result.status,'halted');assert.ok(result.integrityFailureCount);
 const incidents=e.store.list('incident');assert.equal(incidents.length,1);assert.equal(incidents[0].data.kind,'published-integrity');
 assert.equal(incidents[0].data.evidence.snapshot,result.snapshot);assert.deepEqual(incidents[0].data.evidence.findings,result.findings);
 assert.ok(result.findings.some(f=>f.code==='index_parent'));
 const halt=e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get()!,notices=retainedNotices(e,f.a.account);
 assert.equal(JSON.parse(String(halt.value)).incident,incidents[0].id);assert.equal(notices.length,1);assert.equal(notices[0].data.incident,incidents[0].id);
 const blocked=()=>{
  assert.throws(()=>e.read(f.s.token,f.m.index),{code:'memoir_unavailable'});assert.throws(()=>e.funding.beforeCall(mgr.task),{code:'memoir_unavailable'});
  assert.deepEqual(e.editor.launch(f.m.memoir,{},key()),{task:null,status:'integrity_halt'});assert.deepEqual(work(),before);
  assert.deepEqual(e.store.list('incident'),incidents);assert.throws(()=>e.tasks.failureNotices(f.s.token),{code:'memoir_unavailable'});assert.deepEqual(retainedNotices(e,f.a.account),notices);
  assert.deepEqual(e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get(),halt);
 };
 blocked();assert.equal(e.auditIntegrity(f.m.memoir).status,'halted');blocked();
 e.close();e=new Engine(f.path,undefined,{unit:f.unit});attachFixtureResources(e,f.hostPath);
 assert.throws(()=>e.editor.explore(mgr.token),{code:'memoir_unavailable'});blocked();
 // Removing the fictional corruption alone is not authority to release the stop.
 e.store.put(original);const clean=e.auditIntegrity(f.m.memoir);assert.ok('currentInspection' in clean);assert.equal(clean.currentInspection,'no_invariant_failure_found');assert.equal(clean.status,'halted');blocked();
 prepare(independent.e,independent.s.token,independent.m.index);assert.equal(independent.e.read(independent.s.token,independent.m.index).status,'delivered');assert.equal(independent.e.store.list('incident').length,0);
 }finally{e.close();independent.e.close();}
});

test('oversized content and unavailable foreign recommendations do not alone trigger integrity halt',()=>{
 const {e,m}=setup();try{
 const upstream={index:'unavailable-optional-page'},p=e.store.get<Page>(m.index)!;p.data.body='Useful knowledge. '.repeat(600);p.data.requires=[upstream.index];e.store.put(p);
 const result=e.auditIntegrity(m.memoir);assert.equal(result.status,'no_invariant_failure_found');assert.equal(result.integrityFailureCount,0);assert.ok(result.findings.some(f=>f.code==='oversized'));assert.ok(result.findings.some(f=>f.code==='recommendation_unavailable'));
 assert.equal(e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get(),undefined);
 }finally{e.close();}
});

test('cyclic recommendations stay readable and produce no integrity incident',()=>{
 const {e,m,s}=setup();try{
 const p=e.store.get<Page>(m.index)!;p.data.requires=[p.id];e.store.put(p);
 assert.equal(e.read(s.token,m.index).status,'delivered');
 const result=e.auditIntegrity(m.memoir);assert.equal(result.status,'no_invariant_failure_found');assert.equal(result.integrityFailureCount,0);
 assert.equal(e.store.list('incident').length,0);
 }finally{e.close();}
});

test('encountering a published canonical-parent cycle on read trips the system after preserving evidence',()=>{
 const f=setup(),{e,m,s}=f;try{
 const p=e.store.get<Page>(m.index)!;p.data.parent=p.id;e.store.put(p);
 assert.throws(()=>e.read(s.token,m.index),{code:'integrity_halt'});assert.equal(e.store.list('incident').length,1);assert.throws(()=>e.tasks.failureNotices(s.token),{code:'memoir_unavailable'});assert.equal(retainedNotices(e,f.a.account).length,1);
 }finally{e.close();}
});

test('an unavailable foreign recommendation cannot mask a published canonical-parent cycle',()=>{
 const {e,m}=setup();try{
 const foreign={index:'unavailable-optional-page'},p=e.store.get<Page>(m.index)!;p.data.parent=m.index;p.data.requires=[foreign.index];e.store.put(p);
 const result=e.auditIntegrity(m.memoir);assert.equal(result.status,'halted');assert.ok(result.findings.some(f=>f.code==='preparation_cycle'));
 }finally{e.close();}
});

test('published canonical-parent cycle encountered through task preparation trips a durable halt outside a read transaction',()=>{
 const f=setup(),m=f.m;let e=f.e;try{
 const mgr=activeEditor(f),task=e.store.get(mgr.task)!;
 const p=e.store.get<Page>(m.index)!;p.data.parent=m.index;e.store.put(p);
 assert.throws(()=>e.editor.explore(mgr.token),{code:'integrity_halt'});assert.equal(e.store.list('incident').length,1);
 const incident=e.store.list('incident')[0],notices=retainedNotices(e,f.a.account),halt=e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get();
 assert.deepEqual(incident.data.evidence,{page:m.index,code:'preparation_cycle'});assert.equal(notices[0].data.incident,incident.id);assert.deepEqual(e.store.get(mgr.task),task);assert.deepEqual(e.store.get(m.index),p);
 e.close();e=new Engine(f.path,undefined,{unit:f.unit});attachFixtureResources(e,f.hostPath);
 assert.deepEqual(e.store.list('incident'),[incident]);assert.throws(()=>e.tasks.failureNotices(f.s.token),{code:'memoir_unavailable'});assert.deepEqual(retainedNotices(e,f.a.account),notices);assert.deepEqual(e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get(),halt);
 assert.throws(()=>e.editor.explore(mgr.token),{code:'memoir_unavailable'});assert.throws(()=>e.funding.beforeCall(mgr.task),{code:'memoir_unavailable'});assert.deepEqual(e.store.get(mgr.task),task);
 }finally{e.close();}
});

test('editor read of a non-required published child preserves a durable halt after its read transaction rolls back',()=>{
 const f=setup(),m=f.m;let e=f.e;try{
  const {shipping}=nativeChildren(f),mgr=activeEditor(f);assert.equal(mgr.required.includes(shipping),false);prepare(e,mgr.token,shipping);
  const credit=e.store.db.prepare('SELECT * FROM credits WHERE session=? AND page=?').get(mgr.session,shipping);
  const deliveries=()=>e.store.db.prepare("SELECT count(*) n FROM events WHERE type='page_delivered' AND json_extract(data,'$.page')=?").get(shipping)!.n;
  const before=deliveries(),p=e.store.get<Page>(shipping)!;p.data.parent=shipping;e.store.put(p);
  assert.throws(()=>e.read(mgr.token,shipping),{code:'integrity_halt'});
  assert.equal(deliveries(),before);assert.deepEqual(e.store.db.prepare('SELECT * FROM credits WHERE session=? AND page=?').get(mgr.session,shipping),credit);assert.deepEqual(e.store.get(shipping),p);
  const incidents=e.store.list('incident'),notices=retainedNotices(e,f.a.account);assert.equal(incidents.length,1);assert.deepEqual(incidents[0].data.evidence,{page:shipping,code:'preparation_cycle'});assert.equal(notices[0].data.incident,incidents[0].id);
  e.close();e=new Engine(f.path,undefined,{unit:f.unit});attachFixtureResources(e,f.hostPath);
  assert.deepEqual(e.store.list('incident'),incidents);assert.throws(()=>e.tasks.failureNotices(f.s.token),{code:'memoir_unavailable'});assert.deepEqual(retainedNotices(e,f.a.account),notices);assert.throws(()=>e.read(mgr.token,shipping),{code:'memoir_unavailable'});
 }finally{e.close();}
});

for(const corruption of ['missing','mismatched'] as const)for(const actor of ['external','editor'] as const)test(`${actor} read encounters a ${corruption} published parent before any audit and preserves the stop across reopen`,()=>{
 const f=setup();let e=f.e;try{
  const {shipping,returns}=nativeChildren(f),mgr=activeEditor(f),reader=actor==='external'?f.s:mgr;
  assert.equal(mgr.required.includes(shipping),false);prepare(e,reader.token,shipping);prepare(e,reader.token,returns);
  assert.equal(e.read(reader.token,shipping).status,'delivered');
  e.unsent.add(f.s.token,f.m.memoir,{kind:'message',text:'Inspect the workshop routes for newly arriving volunteers.'},key());e.unsent.send(f.s.token,f.m.memoir,key());
  assert.equal(e.editor.candidates(f.m.memoir).length,1);
  const work=()=>({tasks:e.store.list('task'),cycles:e.store.list('editor-cycle')}),beforeWork=work();
  const credit=()=>e.store.db.prepare('SELECT * FROM credits WHERE session=? AND page=?').get(reader.session,shipping);
  const deliveries=()=>e.store.db.prepare("SELECT count(*) n FROM events WHERE type='page_delivered' AND json_extract(data,'$.page')=?").get(shipping)!.n;
  const beforeCredit=credit(),beforeDeliveries=deliveries(),original=e.store.get<Page>(shipping)!,corrupt=structuredClone(original);
  corrupt.data.parent=corruption==='missing'?'missing-local-parent':returns;
  if(corruption==='missing')assert.equal(e.store.get(corrupt.data.parent),undefined);
  else {assert.equal(e.store.get(returns)!.state,'active');assert.equal(e.store.get<Page>(returns)!.data.links.some(l=>!l.door&&l.target===shipping),false);}
  e.store.put(corrupt);
  // The read is the first encounter: an administrative scan must not cause the stop.
  assert.equal(e.store.list('incident').length,0);assert.equal(e.tasks.failureNotices(f.s.token).items.length,0);
  assert.throws(()=>e.read(reader.token,shipping),{code:'integrity_halt'});
  const incidents=e.store.list('incident'),notices=retainedNotices(e,f.a.account),halt=e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get();
  assert.equal(incidents.length,1);assert.equal(incidents[0].data.kind,'published-integrity');
  assert.deepEqual(incidents[0].data.evidence,{page:shipping,code:corruption==='missing'?'canonical_parent_unavailable':'canonical_parent_mismatch',target:corrupt.data.parent});
  assert.equal(notices.length,1);assert.equal(notices[0].data.incident,incidents[0].id);assert.ok(halt);assert.equal(JSON.parse(String(halt.value)).incident,incidents[0].id);
  const blocked=()=>{
   assert.throws(()=>e.read(reader.token,shipping),{code:'memoir_unavailable'});assert.throws(()=>e.read(f.s.token,f.m.index),{code:'memoir_unavailable'});
   assert.throws(()=>e.funding.beforeCall(mgr.task),{code:'memoir_unavailable'});assert.deepEqual(e.editor.launch(f.m.memoir,{},key()),{task:null,status:'integrity_halt'});
   assert.deepEqual(work(),beforeWork);assert.deepEqual(credit(),beforeCredit);assert.equal(deliveries(),beforeDeliveries);
   assert.deepEqual(e.store.list('incident'),incidents);assert.throws(()=>e.tasks.failureNotices(f.s.token),{code:'memoir_unavailable'});assert.deepEqual(retainedNotices(e,f.a.account),notices);assert.deepEqual(e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get(),halt);
  };
  blocked();assert.deepEqual(e.store.get(shipping),corrupt);
  e.close();e=new Engine(f.path,undefined,{unit:f.unit});attachFixtureResources(e,f.hostPath);blocked();assert.deepEqual(e.store.get(shipping),corrupt);
  // Repairing the fictional pointer and rescanning do not authorize release.
  e.store.put(original);const clean=e.auditIntegrity(f.m.memoir);assert.ok('currentInspection' in clean);assert.equal(clean.currentInspection,'no_invariant_failure_found');assert.equal(clean.status,'halted');blocked();
 }finally{e.close();}
});

test('task preparation encounters a missing published parent outside a read transaction',()=>{
 const f=setup();let e=f.e;try{
  const mgr=activeEditor(f),original=e.store.get<Page>(f.m.index)!,corrupt=structuredClone(original);corrupt.data.parent='missing-local-parent';e.store.put(corrupt);
  assert.equal(e.store.inTransaction,false);assert.throws(()=>e.editor.explore(mgr.token),{code:'integrity_halt'});
  const incidents=e.store.list('incident'),notices=retainedNotices(e,f.a.account);assert.equal(incidents.length,1);
  assert.deepEqual(incidents[0].data.evidence,{page:f.m.index,code:'canonical_parent_unavailable',target:'missing-local-parent'});assert.equal(notices[0].data.incident,incidents[0].id);
  e.close();e=new Engine(f.path,undefined,{unit:f.unit});attachFixtureResources(e,f.hostPath);
  assert.deepEqual(e.store.list('incident'),incidents);assert.throws(()=>e.tasks.failureNotices(f.s.token),{code:'memoir_unavailable'});assert.deepEqual(retainedNotices(e,f.a.account),notices);assert.throws(()=>e.editor.explore(mgr.token),{code:'memoir_unavailable'});
 }finally{e.close();}
});

test('unknown read targets and unavailable task roots are ordinary refusals, not broken published edges',()=>{
 const f=setup(),{e,m,s}=f;try{
  nativeChildren(f);const mgr=activeEditor(f);
  assert.throws(()=>e.read(s.token,'unknown-page'),{code:'unavailable'});
  const task=e.store.get(mgr.task)!;task.data.required.push('unavailable-task-page');e.store.put(task);
  assert.throws(()=>e.editor.explore(mgr.token),{code:'unavailable'});
  assert.equal(e.store.list('incident').length,0);assert.equal(e.tasks.failureNotices(s.token).items.length,0);assert.equal(e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get(),undefined);
  assert.equal(e.read(s.token,m.index).status,'delivered');e.funding.beforeCall(mgr.task);
 }finally{e.close();}
});

test('a healthy published path still allows an editor to read a legitimate changed-parent draft',()=>{
 const f=setup(),{e,m}=f;try{
  const {shipping,returns}=nativeChildren(f),mgr=activeEditor(f);prepare(e,mgr.token,shipping);prepare(e,mgr.token,returns);
  e.tasks.scratchpad(mgr.token,'Keep both fictional procedures intact while placing returns under shipping.',key());
  e.reorganizationCheck(mgr.token,{original:'Read both published fictional procedures.',preservation:'Keep their full text and distinct purpose.',connections:'Move only the returns canonical link.'},key());
  e.reorganizationProtect(mgr.token,[m.index,shipping,returns],false,key());
  e.prepareEdit(mgr.token,m.index);e.draft(mgr.token,m.index,markdown('Index',opening+'\n\n[[shipping]] explains outgoing and returned materials.'),key());
  e.prepareEdit(mgr.token,shipping);e.draft(mgr.token,shipping,markdown('Shipping',opening+'\n\n[[returns]] explains how returned materials join the procedure.'),key());
  assert.deepEqual(e.preparationStatus(mgr.token,returns).map(p=>p.id),[m.index,shipping,returns]);
  const read=e.read(mgr.token,returns);assert.equal(read.status,'delivered');assert.equal('derived' in read&&read.derived,true);
  assert.equal(e.store.get<Page>(returns)!.data.parent,m.index);assert.equal(e.store.list('incident').length,0);assert.equal(e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get(),undefined);
 }finally{e.close();}
});

test('a local canonical-parent cycle reached by an optional door is an integrity fault',()=>{
 const {e,m}=setup();try{
  const target=child(e,m.memoir,m.index,'Loop'),p=e.store.get<Page>(target)!;p.data.parent=target;e.store.put(p);
  const index=e.store.get<Page>(m.index)!;index.data.links=[{target,door:true}];e.store.put(index);
  assert.equal(e.auditIntegrity(m.memoir).status,'halted');
 }finally{e.close();}
});

test('an invalid unpublished candidate is refused without declaring the published system broken',()=>{
 const {e,m,s}=setup();try{
 const w=commissioned(e,m.memoir,s.token,[m.index]);e.prepareEdit(w.token,m.index);
 e.prepareEdit(w.token,e.store.unit.ordinary.root);e.draft(w.token,null,markdown('Loop A',opening+'\n\n[[loop-b]] introduces the other proposed page.'),key());
 e.prepareEdit(w.token,e.store.unit.ordinary.root);e.draft(w.token,null,markdown('Loop B',opening+'\n\n[[loop-a]] returns to the first proposed page.'),key());
 assert.throws(()=>e.review(w.token,'Invalid','Invalid candidate.',[],key()),{code:'preparation_cycle'});
 assert.equal(e.store.list('incident').length,0);assert.equal(e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get(),undefined);
 }finally{e.close();}
});

test('editor and Atlas share prepared-context readership and explicit cross-branch reference',()=>{
 const now='2026-10-21T12:00:00.000Z',f=setup(()=>now),{e,m,a,s}=f;
 try{
  const shipping=child(e,m.memoir,m.index,'Shipping'),returns=child(e,m.memoir,m.index,'Returns');
  prepare(e,s.token,shipping);prepare(e,s.token,returns);e.read(s.token,shipping);
  const other=e.contexts.open(a.token,'separate');prepare(e,other.token,other.entry);prepare(e,other.token,shipping);
  const explored=e.editor.explore(s.token),node=explored.pages.find(p=>p.page===returns)!;
  assert.equal(node.readership!.contexts,1);assert.equal(node.readership!.reach,.5);
  const usage=e.editor.pageUsage(s.token,returns,1,shipping);
  const view=e.structureForAccount(a.token,{root:returns,depth:0,reference:shipping});
  assert.deepEqual(usage.readership,view.root.readership);
  // Atlas identifies which population the signed-in account selected. Every
  // other field, including the time coverage and reference, must still match.
  assert.deepEqual(view.readActivity,{...usage.readActivity,scope:'memoir'});
  assert.equal(usage.readership!.sharedContexts,1);assert.equal(usage.readership!.reach,.5);
  const independent=setup(),foreign=independent.m;independent.e.close();
  assert.throws(()=>e.editor.pageUsage(s.token,returns,30,foreign.index),{code:'unavailable'});
  assert.throws(()=>e.structureForAccount(a.token,{root:returns,reference:foreign.index}),{code:'unavailable'});
  // Page relocation does not retroactively change its observed co-reading set.
  const moved=e.store.get<Page>(returns)!;moved.data.parent=shipping;e.store.put(moved);
  assert.deepEqual(e.editor.pageUsage(s.token,returns,30,shipping).readership,usage.readership);
 }finally{e.close();}
});
