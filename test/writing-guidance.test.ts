import {releasedStorage} from './released-storage.ts';
import {Store} from '../src/store.ts';
import {setupUnit} from './native-helpers.ts';
import {join} from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {Engine} from '../src/engine/core.ts';
import {writingGuidanceSeed} from '../src/auxiliary-memories.ts';
import {setup as legacySetup,prepare,worker,editor,markdown,fixtureScribe,attachFixtureResources} from './helpers.ts';
import {asVersion2,convertVersion2} from './helpers.ts';
import {resolveJson} from '../src/content.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {readingReach} from '../src/reading-access.ts';
import {workerTools} from '../src/runner.ts';
import {longIds} from '../src/handles.ts';
const key=()=>crypto.randomUUID();

/** Ordinary management has one current policy model; the legacy case below
 * exercises actual once-only storage conversion, not ordinary authoring. */
function setup(){const f=setupUnit();attachFixtureResources(f.e,join(f.root,'host.sqlite'));f.e.setResource('simulation',true);return f;}

test('memoirs founded before writing guidance gain it once in the storage conversion, without changing existing pages (#790)',()=>{
 const {store:e,m,path}=releasedStorage();
 // Every page and revision outside writing guidance, as stored.
 const pages=()=>{const d=new DatabaseSync(path,{readOnly:true});try{return d.prepare(`SELECT r.* FROM records r LEFT JOIN records o ON o.id=r.memoir
  WHERE r.kind IN ('page','revision') AND coalesce(json_extract(o.data,'$.kind'),'')<>'writing' ORDER BY r.id`).all()
  .map(r=>({id:r.id,data:'refs' in r?JSON.stringify(resolveJson(d,r)):r.data}));}finally{d.close();}};
 e.close();
 // Remove what founding now adds, as an earlier release left it.
 {const d=new DatabaseSync(path);
  asVersion2(d);d.exec('BEGIN');
  d.prepare("DELETE FROM history_order WHERE memoir=?").run(m.writing);
  d.prepare("DELETE FROM records WHERE memoir=? OR id=? OR json_extract(data,'$.target')=?").run(m.writing,m.writing,m.writing);
  d.prepare("UPDATE records SET data=json_remove(data,'$.writing') WHERE id IN (?,?,?)").run(m.memoir,m.manager,m.guidance);
  d.prepare("DELETE FROM config WHERE key IN ('writing-guidance',?)").run(`usage-since:${m.writing}`);
  d.exec('COMMIT');d.close();}
 const before=pages();convertVersion2(path);
 let again=new Store(path);
 try{
  const writing=again.get(m.memoir)!.data.writing;
  assert.equal(typeof writing,'string');assert.equal(again.get(writing)!.data.kind,'writing');
  for(const id of [m.memoir,m.manager,m.guidance])assert.equal(again.get(id)!.data.writing,writing);
  assert.equal(again.get(again.get(writing)!.data.index)!.data.body,writingGuidanceSeed);
  for(const from of [m.memoir,m.manager])assert.ok(again.get(`${from}:${writing}`));
  assert.deepEqual(pages(),before);
  // Reopening changes nothing, and the conversion does not repeat.
  const records=()=>again.db.prepare('SELECT id,kind,data FROM records ORDER BY id').all();
  const migrated=records();
  again.close();assert.throws(()=>convertVersion2(path),{code:'storage_change'});again=new Store(path);
  assert.deepEqual(records(),migrated);
  assert.equal(again.get(m.memoir)!.data.writing,writing);
  assert.equal(again.list('memoir').filter(r=>r.data.kind==='writing'&&r.data.budget===m.memoir).length,1);
  assert.deepEqual(pages(),before);
 }finally{again.close();}
});

test('the background editor names private editor memory on the actual worker tools; other names reach nothing (#742)',async()=>{
 const {e,m,s}=setup();try{
  const mgr=editor(e,m.memoir,s.token),tools=workerTools(e,mgr.token,'editor');
  const run=async(name:string,args:any)=>{try{return JSON.parse(((await tools.find(t=>t.name===name)!.execute(key(),args)).content[0] as any).text);}catch(error:any){return {error:error.code};}};
  const opening=e.editor.opening(mgr.task);
  assert.deepEqual(opening.editorMemory,{memoir:'workshop-editor-memory',index:'workshop-editor-memory:index'});
  assert.equal('guidance' in opening||'writing' in opening,false);
  const memoir=opening.editorMemory.memoir;
  assert.equal(tools.some(t=>['memory','editor_scribe_launch'].includes(t.name)),false,'Retired contribution and child-launch tools stay absent.');
  const excerpt='Keep topics brief.',item='The owner prefers brief topics.';
  assert.equal((await run('source',{memoir,title:'Fictional owner, October 18, 2026',excerpt})).source,1);
  assert.equal((await run('contribute',{memoir,text:item,sources:[1]})).item,1);
  const unsent=await run('unsent',{memoir});assert.equal(unsent.items.length,1);assert.equal(unsent.items[0].text,item);
  const sent=await run('send',{memoir});assert.equal(sent.batches.length,1);
  const batch=sent.batches[0].batch,stored=e.store.get(batch)!;
  assert.equal(stored.memoir,m.editor);assert.equal(stored.data.kind,'report');assert.equal(stored.data.items[0].text,item);
  assert.equal(stored.data.sources.length,2);
  const handler=worker(e,m.editor,batch),task=e.store.get(handler.task)!;
  assert.equal(task.memoir,m.editor);assert.equal(task.data.role,'report');assert.equal(task.parent,'');
  const packet=e.batches.read(handler.token);assert.equal(packet.complete,true);
  const report=longIds(e.store,JSON.parse(packet.text));assert.equal(report.items[0].text,item);
  assert.equal(e.sourceRead(handler.token,report.sources[0].source).content,excerpt);
  assert.equal(e.sourceRead(handler.token,report.sources[1].source).content,item);
  const ordinary=worker(e,m.memoir);
  for(const {source} of report.sources)assert.throws(()=>e.sourceRead(ordinary.token,source),{code:'unavailable'});
  e.batches.confirm(handler.token,{item:1,result:'unchanged',reason:'The fictional preference needs no page change for this routing test.'},key());
  const reply='Inspected the private preference without changing pages.';
  e.tasks.finish(handler.token,'success',reply,key());
  assert.ok((await run('wait',{batch})).reply.includes(reply));
  assert.equal((await run('unsent',{memoir})).items.length,0);
  assert.equal(e.store.list('batch',{memoir:m.memoir}).length,0,'Private contribution does not produce an ordinary report.');
  const baseline=()=>['unsent_items','batch','task','source'].map(kind=>e.store.list(kind));
  const before=baseline();
  for(const memoir of ['system','no-such-memoir','workshop-report-guidance','workshop-writing-guidance']){
   assert.equal((await run('source',{memoir,title:'Rejected source',excerpt:'Do not retain this.'})).error,'unavailable');
   assert.equal((await run('contribute',{memoir,text:'Do not retain this.',sources:'own account'})).error,'unavailable');
   assert.equal((await run('send',{memoir})).error,'unavailable');
   assert.deepEqual(baseline(),before,'Invalid named destinations have no contribution or execution effects.');
  }
 }finally{e.close();}
});
