import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runScenario} from '../src/scenario.ts';
import {openUnitEngine} from '../src/unit-engine.ts';

test('documented scenario publishes and answers a sourced contribution in one native unit',t=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-scenario-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const directory=join(root,'scenario'),result=runScenario(directory),json=(name:string)=>JSON.parse(readFileSync(join(directory,name),'utf8'));
  const operations=json('operations.json'),exported=json('memory.json'),unit=JSON.parse(readFileSync(join(directory,'unit','unit.json'),'utf8'));
  assert.equal(existsSync(join(directory,'instance.sqlite')),false);
  assert.equal(operations.some((o:any)=>o.error),false);assert.equal(operations.some((o:any)=>o.name==='found'),false);
  assert.equal(operations.filter((o:any)=>o.name==='edit.prepare').length,2);
  assert.equal(result.operations,operations.length);assert.equal(exported.memoir.id,unit.memoir);
  assert.match(exported.pages[0].body,/deliveries to end by 17:00/);
  assert.equal(exported.sources.length,1);
  const source=exported.sources.find((source:any)=>source.data.content==='The Harbour Room requires deliveries to end by 17:00.');
  assert.ok(source);assert.ok(exported.pages[0].body.includes(source.id));
  assert.equal(exported.requests[0].data.items[0].text,'Retain the venue delivery deadline.');
  assert.equal(exported.publications.length,1);assert.equal(exported.revisions.length,2);
  assert.equal(exported.tasks.find((task:any)=>task.id===result.task).state,'finished');
  assert.equal(exported.requests[0].data.items[0].result,'saved');
  assert.match(exported.requests[0].data.reply.text,/Saved the fictional deadline and answered the request/);
  for(const page of [...exported.pages,...exported.revisions.map((r:any)=>r.data.page)])assert.equal(page.memoir,unit.memoir);
  assert.equal(exported.pages.some((page:any)=>page.id===unit.editor.root),false);
  const engine=openUnitEngine(join(directory,'unit'));
  try{
    const reader=engine.createAccount(unit.memoir,'Unrelated visitor');
    const publicView=engine.exportForAccount(reader.token);
    assert.deepEqual(publicView.requests,[]);assert.deepEqual(publicView.tasks,[]);
    assert.doesNotMatch(JSON.stringify(publicView),/Retain the venue delivery deadline|Saved the fictional deadline and answered the request/);
    assert.deepEqual(publicView.sources,exported.sources);
    assert.equal(engine.store.list('memoir').filter(m=>['guidance','writing'].includes(m.data.kind)).length,0);
    assert.equal(engine.store.list('memoir').length,3);
    assert.equal(engine.store.list('task').length,1);assert.equal(engine.store.get(result.task!)!.state,'finished');
    assert.match(engine.store.list('batch')[0].data.reply.text,/Saved the fictional deadline and answered the request/);
    assert.equal(engine.store.list('report-source')[0].data.content,'Retain the venue delivery deadline.');
    assert.equal(engine.store.list('inference').length,0);assert.equal(engine.store.list('resource').length,0);
    assert.equal(engine.internalExecution.size,0);
    assert.match(readFileSync(join(directory,`${unit.ordinary.root}.md`),'utf8'),/Memoir revision/);
  }finally{engine.close();}
  assert.throws(()=>runScenario(directory),{code:'EEXIST'});
});
