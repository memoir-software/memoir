import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setup,worker,prepare,markdown,sendMemory} from './helpers.ts';
import {seed,continuationCheckpoint,caseText,runScribeGrowth,type GrowthFixture} from '../tools/v04-scribe-growth.ts';
import {resolveHandle} from '../src/handles.ts';
import {workerTools} from '../src/runner.ts';
const key=()=>crypto.randomUUID();
const fixture=JSON.parse(readFileSync(new URL('../tools/fixtures/session-report-continuation-h2.json',import.meta.url),'utf8')) as GrowthFixture;

test('growth intake uses current contributions for knowledge and reader experience in one report',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-growth-intake-'))),output=join(root,'prepared');
  const fixturePath=fileURLToPath(new URL('../tools/fixtures/cinema-scanner-mixed-report.json',import.meta.url));
  const input=JSON.parse(readFileSync(fixturePath,'utf8')) as GrowthFixture;
  const result=await runScribeGrowth(output,fixturePath,fileURLToPath(new URL('../runtime.json',import.meta.url)),undefined,true);
  assert.equal(result.state,'prepared-without-inference');assert.ok('providerCalls' in result);assert.equal(result.providerCalls,0);
  const calls=readFileSync(join(output,'scanner-update/contributor.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(calls.filter(call=>call.input.command==='send').length,1);
  assert.deepEqual(calls.filter(call=>call.input.command==='contribute').map(call=>call.input.arguments.text),[input.contributions[0].text,...input.contributions[0].reports!]);
  assert.deepEqual(calls.find(call=>call.input.command==='contribute').input.arguments.pages,input.contributions[0].pages);
  assert.equal(calls.find(call=>call.input.command==='source').input.arguments.excerpt,input.contributions[0].source!.excerpt);
  const pending=JSON.parse(readFileSync(join(output,'result.json'),'utf8')).pending;
  assert.equal(pending.batches.length,1);assert.equal(pending.tasks.length,1);
  assert.equal(pending.batches[0].data.items.length,2);
  assert.ok(pending.batches[0].data.items.every((item:any)=>item.kind==='report'));
});

test('connected-cycle preparation retains genuine reports without prewritten issues or editor decisions',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-connected-cycle-'))),output=join(root,'prepared');
  const fixturePath=fileURLToPath(new URL('../tools/fixtures/observatory-editor-cycle.json',import.meta.url));
  const result=await runScribeGrowth(output,fixturePath,fileURLToPath(new URL('../runtime.json',import.meta.url)),undefined,true,undefined,true);
  assert.equal(result.state,'prepared-without-inference');
  const manifest=JSON.parse(readFileSync(join(output,'manifest.json'),'utf8'));
  assert.equal(manifest.editorMaintenance,true);assert.equal(manifest.contributionCount,5);
  const before=JSON.parse(readFileSync(join(output,'initial.json'),'utf8'));
  assert.equal(before.curationIssues.length,0);assert.equal(before.companions.length,0);
  const pending=JSON.parse(readFileSync(join(output,'result.json'),'utf8')).pending;
  assert.equal(pending.batches.length,1);assert.equal(pending.tasks.length,1);
  assert.equal(pending.tasks[0].data.role,'report');
  assert.equal(pending.batches[0].data.items.length,1);
});

test('a feedback-only report uses retained evidence without an invented source',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-held-evidence-'))),output=join(root,'prepared');
  const input=JSON.parse(readFileSync(new URL('../tools/fixtures/observatory-editor-cycle.json',import.meta.url),'utf8')) as GrowthFixture;
  input.contributions=[input.contributions.at(-1)!];assert.equal(input.contributions[0].source,undefined);
  const fixturePath=join(root,'fixture.json');writeFileSync(fixturePath,JSON.stringify(input));
  await runScribeGrowth(output,fixturePath,fileURLToPath(new URL('../runtime.json',import.meta.url)),undefined,true,undefined,true);
  const calls=readFileSync(join(output,'existing-source-qualification/contributor.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(calls.filter(call=>call.input.command==='source').length,0);
  assert.equal(calls.filter(call=>call.input.command==='contribute').length,1);
  const pending=JSON.parse(readFileSync(join(output,'result.json'),'utf8')).pending;
  assert.equal(pending.batches[0].data.items.length,1);assert.equal(pending.batches[0].data.items[0].kind,'report');
});

test('controlled continuation prepares before qualifying owner direction or maintenance dispatch',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-continuation-editor-'))),output=join(root,'prepared');
  const input={...fixture,editorRequest:'Improve the equipment-check route for volunteers preparing a shared session; retain the useful comparison table and source qualifications.'};
  const fixturePath=join(root,'fixture.json');writeFileSync(fixturePath,JSON.stringify(input));
  const result=await runScribeGrowth(output,fixturePath,fileURLToPath(new URL('../runtime.json',import.meta.url)),undefined,true,undefined,true);
  assert.equal(result.state,'prepared-without-inference');
  const pending=JSON.parse(readFileSync(join(output,'result.json'),'utf8')).pending;
  assert.equal(pending.tasks.length,1);assert.equal(pending.tasks[0].data.role,'report');
  assert.match(pending.tasks[0].data.assignment,/first session only.*unpublished draft/s);
  const manifest=JSON.parse(readFileSync(join(output,'manifest.json'),'utf8'));
  assert.equal(manifest.ownerDirection.text,input.editorRequest);
  assert.match(manifest.ownerDirection.delivery,/not sent during preparation/);
});

function setupReport(){
  const f=setup(),{e,m,a,s}=f;
  const seeded=seed(e,a.token,m.memoir,m.index,fixture);
  prepare(e,s.token,m.index);
  e.unsent.add(s.token,m.memoir,{kind:'report',text:'Correct the pump record and repair its route.'},key());
  const batch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch;
  const w=worker(e,m.memoir,batch);
  const draft=(token:string,page:string)=>{
    prepare(e,token,page);e.prepareEdit(token,page);
    const current=e.page(page);e.draft(token,page,markdown(current.title,current.body+'\n\nUnfinished fictional edit.'),key());
  };
  return {...f,seeded,batch,w,draft};
}

test('continuation witness binds the handed-off task, target draft and published base',()=>{
  const {e,seeded,batch,w,draft}=setupReport();try{
    draft(w.token,seeded.ids.pump);
    assert.throws(()=>continuationCheckpoint(e,w.task,batch,seeded.ids.pump),/normal handoff/);
    e.tasks.handoff(w.token,'Pump draft unfinished; reconcile the current page before finishing.',key());
    const witness=continuationCheckpoint(e,w.task,batch,seeded.ids.pump);
    assert.equal(witness.session,w.session);assert.equal(witness.draft.page,seeded.ids.pump);
    assert.equal(witness.draft.baseRevision,e.page(seeded.ids.pump).revision);
    assert.match(witness.draft.body,/Unfinished fictional edit/);
  }finally{e.close();}
});

test('an unrelated retained draft and another task’s target draft cannot prove the conflict precondition',()=>{
  const {e,m,seeded,batch,w,draft}=setupReport();try{
    draft(w.token,m.index);e.tasks.handoff(w.token,'Only the index is drafted.',key());
    const other=worker(e,m.memoir);draft(other.token,seeded.ids.pump);
    assert.equal(e.store.list('draft',{state:'active'}).length,2);
    assert.throws(()=>continuationCheckpoint(e,w.task,batch,seeded.ids.pump),/retain a draft of the concurrently changed page/);
  }finally{e.close();}
});

test('correction fixture starts with a source-verifiable error, distinct from its uncertain new observation',()=>{
  const {e,m,a,seeded}=setupReport();try{
    assert.match(e.page(seeded.ids.pump).body,/November 1, 2026.*9 litres/);
    assert.match(fixture.seed.source.excerpt,/November 1 measurement was 10/);
    assert.match(fixture.contributions[0].source!.excerpt,/approximately 12/);
    assert.match(fixture.contributions[0].source!.excerpt,/not received an independent calibration check/);
    assert.match(fixture.contributions[0].reports!.join('\n'),/correct that recording error/);
    const before=e.exportForAccount(a.token,m.memoir);
    const readable=caseText(fixture,fixture.contributions[0],before,undefined,'prepared without inference');
    assert.match(readable,/Scripted concurrent update after first-session handoff/);
    assert.ok(readable.includes(fixture.continuation!.source.excerpt));
    assert.ok(readable.includes(fixture.continuation!.paragraph));
    assert.match(readable,/verify whether it actually ran/);
  }finally{e.close();}
});


test('a second report receives the retained branch convention after a source-backed correction',async()=>{
  const input=JSON.parse(readFileSync(new URL('../tools/fixtures/wash-station-guidance.json',import.meta.url),'utf8')) as GrowthFixture;
  const {e,m,a}=setup();
  try{
    const {ids,source,subtreeRule}=seed(e,a.token,m.memoir,m.index,input);
    assert.ok(subtreeRule);
    assert.equal(subtreeRule.page,ids.records);
    const policy=e.store.get('companion:'+ids.records)!;
    assert.equal(policy.data.publication,subtreeRule.publication);
    assert.equal(policy.data.revision,subtreeRule.revision);
    assert.equal(e.store.get(subtreeRule.reviewerTask)?.parent,subtreeRule.editorTask);
    assert.equal(e.store.get(subtreeRule.reviewerTask)?.state,'finished');
    const member=e.createCredential(m.memoir,'Fictional contributor');
    const submit=(part:GrowthFixture['contributions'][number])=>{
      const contributor=e.contexts.open(member.token,key());
      for(const page of [contributor.entry,m.index])prepare(e,contributor.token,page);
      const {title,excerpt}=part.source!;
      const sent=sendMemory(e,contributor.token,part.text,{source:{title,content:excerpt},pages:part.pages});
      const writer=worker(e,m.memoir,sent.batch);
      e.batches.read(writer.token);
      e.sourceRead(writer.token,sent.sources[0]);
      return {...sent,writer};
    };
    const publishReport=(report:ReturnType<typeof submit>,pages:string[],evidence:string[])=>{
      const writer=report.writer;
      const review=e.review(writer.token,'Scripted workshop update','Publish the supplied fictional evidence.',evidence,key());
      e.publish(writer.token,review.token,key());
      e.batches.confirm(writer.token,{item:1,result:'saved',pages},key());
      e.tasks.finish(writer.token,'success','Published the scripted update.',key());
      assert.equal(e.store.get(report.batch)?.state,'replied');
    };
    const [correction,inspection]=input.contributions;
    const first=submit(correction),pump=e.page(ids.pump);
    assert.match(pump.body,/measured 9 litres/);
    assert.match(input.seed.source.excerpt,/November 1 measurement was 10/);
    e.sourceRead(first.writer.token,source);
    prepare(e,first.writer.token,ids.pump);
    e.prepareEdit(first.writer.token,ids.pump);
    // Prescribed edits exercise publication and readback. Model judgment
    // is assessed separately, from a real run with these two reports.
    const corrected=pump.body.replace('measured 9 litres','measured 10 litres')
      +'\n\nThe earlier transcription read 9. Ari Patel later observed approximately 12 on November 12, without independent calibration or a test of causation.[^meter]\n\n[^meter]: '+first.sources[0];
    e.draft(first.writer.token,ids.pump,markdown(pump.title,corrected),key());
    publishReport(first,[ids.pump],[source,first.sources[0]]);

    const second=submit(inspection);
    assert.notEqual(second.writer.task,first.writer.task);
    assert.notEqual(second.writer.session,first.writer.session);
    const rule=input.seed.subtreeRule!.text;
    assert.ok(!JSON.stringify(inspection).includes('Station changes'));
    assert.ok(!e.store.get(second.writer.task)!.data.assignment.includes(rule));
    prepare(e,second.writer.token,ids.pump);
    const edited=e.read(second.writer.token,ids.pump);
    assert.ok(edited.status==='delivered' && edited.markdown.includes('measured 10 litres'));
    const editPrepare=workerTools(e,second.writer.token,'report').find(tool=>tool.name==='edit_prepare')!;
    const delivery=await editPrepare.execute(key(),{page:'pump-checks'});
    const block=delivery.content[0];
    assert.ok(block.type==='text');
    const shown=JSON.parse(block.text);
    const fromRecords=shown.proposed.find((entry:{page:string})=>entry.page==='records');
    assert.equal(fromRecords.scope,'subtree');
    assert.equal(fromRecords.revision,subtreeRule.revisionHandle);
    assert.equal(resolveHandle(e.store,fromRecords.revision),subtreeRule.revision);
    assert.ok(shown.rules.includes(rule));

    prepare(e,second.writer.token,ids.station);
    e.prepareEdit(second.writer.token,ids.station);
    const station=e.page(ids.station);
    const account=station.body+'\n\nNia Cole’s inspection record: '+inspection.source!.excerpt+'[^hose]\n\n[^hose]: '+second.sources[0];
    e.draft(second.writer.token,ids.station,markdown(station.title,account),key());
    const updated=e.page(ids.pump);
    const withPointer=updated.body.replace('Simultaneous rinsing |','See Station changes for the November 13 suspension of simultaneous rinsing.[^hose] |')
      +'\n\n[^hose]: '+second.sources[0];
    e.draft(second.writer.token,ids.pump,markdown(updated.title,withPointer),key());
    publishReport(second,[ids.station,ids.pump],[second.sources[0]]);

    const reader=e.contexts.open(e.createCredential(m.memoir,'New volunteer').token,key());
    for(const page of [reader.entry,ids.pump])prepare(e,reader.token,page);
    const plain=e.read(reader.token,ids.pump);
    assert.ok(plain.status==='delivered' && plain.markdown.includes('approximately 12'));
    assert.ok(plain.markdown.includes('See Station changes for the November 13 suspension'));
    assert.ok(!JSON.stringify(plain).includes(rule));
    prepare(e,reader.token,ids.station);
    const restriction=e.read(reader.token,ids.station);
    assert.ok(restriction.status==='delivered' && restriction.markdown.includes(inspection.source!.excerpt));
    assert.equal(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE type='model_request'").get()!.n,0);
  }finally{e.close();}
});
