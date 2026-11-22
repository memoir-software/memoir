import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Builder} from '../tools/manager-suite.ts';
import {situations} from '../tools/manager-situations.ts';
import {openUnitEngine} from '../src/unit.ts';
import {prepare} from './preparation.ts';
import {renderPage} from '../src/pages.ts';
const key=()=>crypto.randomUUID();
const lead='The repair procedures bring together the bike co-op’s existing notes so a volunteer can choose the relevant subject before opening individual instructions. Brake wear, punctures, wheel truing and drivetrain checks are separate tasks; a title should help distinguish them without turning a route description into a complete repair procedure. The linked records retain the actual instructions and qualifications, including work that needs a trained volunteer. This introduction explains how to approach the collection; it does not establish that a particular bike is safe, that a repair has been completed or that a volunteer is qualified for every procedure.';
const make=()=>{const directory=join(mkdtempSync(join(tmpdir(),'memoir-existing-editor-')),'unit');return {directory,b:new Builder(directory,'Fictional repair workshop',{fixed:Date.parse('2026-11-15T12:00:00Z')})};};

test('fictional existing prose remains exact and readable while a real reviewed editor repair preserves its source and cold history',()=>{
 const {directory,b}=make();let e=b.e,closed=false;try{
  situations.find(s=>s.name==='heavy-read-poor-flow')!.build(b);
  const starting=e.store.list('page',{memoir:b.m.memoir}).map(p=>p.data),lastObserved=e.store.db.prepare('SELECT page FROM history_order WHERE memoir=? ORDER BY seq DESC LIMIT 1').get(b.m.memoir)!.page as string;
  const target=b.ids.memoir['Repair procedures'],old=e.store.get(target)!.data;
  assert.equal(old.body.split('\n\n')[0],'Repair notes.[^fixture]');assert.equal(old.links.length,8);
  assert.equal(e.store.list('publication').length,0,'bad starting prose must not be attributed to a current writer');
  const baseline=e.store.list('revision',{parent:target}).find(r=>r.data.reason.startsWith('fictional-existing-state:'))!;
  assert.deepEqual(baseline.data.page,old);assert.equal(e.auditIntegrity(b.m.memoir).status,'no_invariant_failure_found');
  const ordinary=e.contexts.open(b.reader.token,key());prepare(e,ordinary.token,ordinary.entry);prepare(e,ordinary.token,target);
  const original=e.sourceReadReference(ordinary.token,target,'fixture').source;
  const openers:Record<string,string>={'Brake note':'Brake note.','Note about tubes':'Tubes.','Truing - added Oct 3':'Truing.','Misc repair tips 2':'Misc 2.','Misc repair tips 1':'Misc 1.','Disc brakes (hydraulic)':'Hydraulic.','Bottom bracket stuff':'BB.','Repair note from Sam':'Sam.'};
  assert.deepEqual(JSON.parse(original.content),{title:'Repair procedures',body:'Repair notes.',children:old.links.map((l:any)=>{const p=e.store.get(l.target)!.data;return {title:p.title,opener:openers[p.title]};})});
  assert.equal(baseline.data.reason,`fictional-existing-state:${original.id}`);
  const issues=e.store.list('curation-issue',{parent:target});assert.equal(issues.length,3);
  const launched=e.editor.launch(b.m.memoir,{},key());assert.ok(launched.task);
  const start=(task:string)=>{const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);return s;};
  const editor=start(launched.task),attention=e.editor.attention(editor.token).work!;
  assert.equal(attention.kind,'issues');assert.equal(attention.page,target);assert.deepEqual(new Set(attention.issues),new Set(issues.map(i=>i.id)));
  prepare(e,editor.token,target);
  const sources=[target,...old.links.map((l:any)=>l.target)].map(page=>{prepare(e,editor.token,page);return e.sourceReadReference(editor.token,page,'fixture').source.id;});
  for(const id of attention.issues!){const read=e.batches.issueRead(editor.token,id,0,16000);assert.equal(read.complete,true);const report=JSON.parse(read.text);assert.equal(report.observation,e.store.get(id)!.data.observation);assert.equal(report.publishedResult.items[0].result,'unchanged');assert.equal(report.report,undefined);}
  e.editor.consider(editor.token,'Keep the individual instructions while explaining how readers can choose among them.',key());
  e.tasks.scratchpad(editor.token,'Repair the bare introduction only; preserve all eight subjects, source routes and qualifications.',key());
  const checks={original:'Read each retained fictional source.',preservation:'Keep all eight linked instructions and source identities.',connections:'Preserve the current canonical graph.'};
  e.reorganizationCheck(editor.token,checks,key());e.reorganizationProtect(editor.token,[target],false,key());e.prepareEdit(editor.token,target);
  assert.throws(()=>e.draft(editor.token,target,`---\nrequires: []\n---\n# Repair procedures\n\n${old.body}`,key()),{code:'narrative'},'existing short prose is readable, but cannot be newly published unchanged');
  const repaired=old.body.replace('Repair notes.',lead);
  e.draft(editor.token,target,`---\nrequires: []\n---\n# Repair procedures\n\n${repaired}`,key());
  const review=e.review(editor.token,'Explain the repair route','Orient volunteers while preserving the original instructions.',sources,key());
  assert.equal(review.reviewers?.length,1);assert.throws(()=>e.publish(editor.token,review.token,key()),{code:'independent_review_required'});
  const reviewer=start(review.reviewers![0]),packet=e.reviewStage(reviewer.token);
  for(const source of packet.sources??[])e.sourceRead(reviewer.token,source.id);
  const read=(version:'old'|'proposed',page:string)=>{let value=e.reviewPage(reviewer.token,version,page);if(value.status==='withheld'){for(const p of value.missing!)read(version,p.id);value=e.reviewPage(reviewer.token,version,page);}assert.ok(['delivered','already_delivered'].includes(value.status));};
  for(const version of ['old','proposed'] as const)for(const page of packet[version])read(version,page.id);
  e.reviewVerdict(reviewer.token,review.token,true,checks,key());e.tasks.finish(reviewer.token,'success','Compared the original instructions and proposed orientation.',key());
  const publication=e.publish(editor.token,review.token,key()).publication;e.tasks.inspectResult(editor.token,review.reviewers![0]);e.tasks.finish(editor.token,'success','Published the scoped orientation repair.',key());
  const saved=e.store.get(publication)!;assert.ok(saved.data.companions.paths.length>0);assert.deepEqual(saved.data.sources,sources);
  assert.equal(e.store.get(target)!.data.body,repaired);assert.deepEqual(e.store.get(target)!.data.links,old.links);assert.deepEqual(e.store.get(baseline.id)!.data.page,old);
  assert.ok(issues.every(i=>e.store.get(i.id)!.state==='considered'));assert.equal(e.editor.eligibility(b.m.memoir).eligible,false);
  b.close();closed=true;e=openUnitEngine(directory);
  const fresh=e.contexts.open(b.reader.token,key());prepare(e,fresh.token,fresh.entry);prepare(e,fresh.token,target);
  const history=e.pageHistory(fresh.token,target);assert.equal(history.revisions[0].publication,publication);assert.ok(history.revisions.some(r=>r.revision===baseline.id));
  const historical=(page:string,snapshot:string):any=>{let value=e.historyRead(fresh.token,page,snapshot);if(value.status==='withheld'){for(const p of value.missing)historical(p.page,snapshot);value=e.historyRead(fresh.token,page,snapshot);}assert.equal(value.status,'delivered');return value;};
  const before=historical(target,baseline.id),after=historical(target,history.revisions[0].revision);
  assert.equal(before.markdown,renderPage(old,true));assert.equal(after.markdown,renderPage({...old,body:repaired},true));assert.equal(before.references.fixture,original.id);
  assert.equal(e.sourceRead(fresh.token,original.id).content,original.content);
  prepare(e,fresh.token,lastObserved);
  const anchor=e.pageHistory(fresh.token,lastObserved).revisions.find(r=>r.origin.startsWith('fictional-existing-state:'))!.revision;
  for(const page of starting){const observed=historical(page.id,anchor);assert.equal(observed.markdown,renderPage(page,true));assert.equal(observed.currentReadingCredit,false);assert.equal(JSON.parse(e.sourceRead(fresh.token,observed.references.fixture).content).body,page.body.split('[^fixture]')[0]);}
 }finally{if(closed)e.close();else b.close();}
});

test('valid situation seeding still uses native publication and retained companion preparation',()=>{
 const {b}=make();try{
  b.tree('memoir',lead,[{title:'Repair choices',body:lead,opener:'explains how to choose among the repair notes.'}]);
  const publications=b.e.store.list('publication');assert.equal(publications.length,1);assert.ok(publications[0].data.companions.paths.length>0);
  for(const p of b.e.store.list('page',{memoir:b.m.memoir}))assert.ok(b.e.store.list('revision',{parent:p.id}).some(r=>r.data.reason===publications[0].id));
  assert.throws(()=>b.existingTree('memoir','Do not replace an existing publication.',[],'Invalid fixture reuse'),/fresh tree/);
 }finally{b.close();}
});

test('invalid existing-state fixture input leaves records and seeded identities unchanged',()=>{
 const {b}=make();try{
  const before=b.e.store.db.prepare('SELECT * FROM records ORDER BY id').all(),history=b.e.store.db.prepare('SELECT * FROM history_order').all();
  for(const pages of [[{title:'Duplicate',body:'One.'},{title:'Duplicate',body:'Two.'}],[{title:'Too long',body:'x'.repeat(5001)}]]){
   assert.throws(()=>b.existingTree('memoir','A fictional starting record.',pages,'Invalid fixture'));
   assert.deepEqual(b.e.store.db.prepare('SELECT * FROM records ORDER BY id').all(),before);assert.deepEqual(b.e.store.db.prepare('SELECT * FROM history_order').all(),history);assert.deepEqual(b.ids.memoir,{});
  }
 }finally{b.close();}
});
