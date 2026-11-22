import {scriptedNames} from '../tools/scripted-names.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {workerTools} from '../src/runner.ts';
import {fail,MemoirError} from '../src/store.ts';
import {proseLength} from '../src/pages.ts';
import {worker,prepare,markdown,fixtureScribe} from './helpers.ts';
import {setupUnit as setup} from './native-helpers.ts';
const lead='The workshop preserves practical observations so volunteers can prepare a shared session from a common understanding. This record separates the purpose of the guidance from the specific details supplied below, allowing later readers to distinguish established instructions from a fictional example. Each contribution should keep its source and uncertainty intact while improving how the subject is explained. Related pages provide more detail when it helps a particular task; following those routes remains a choice, and the present page supplies the context needed to decide which detail is useful.';
const key=()=>crypto.randomUUID();
/** Publish a page under its canonical parent, as one memory scribe would. */
function seed(e:Engine,memoir:string,index:string,title:string,body:string,parent=index) {
 const w=worker(e,memoir);prepare(e,w.token,parent);e.prepareEdit(w.token,parent);
 const page=e.draft(w.token,null,markdown(title,lead+'\n\n'+body),key()).page;
 e.draft(w.token,parent,markdown(e.page(parent).title,(e.page(parent).body.length<500?lead:e.page(parent).body)+`\n\n[[${title.toLowerCase()}]] explains ${title.toLowerCase()}.`),key());
 for(const target of [parent,page])e.prepareEdit(w.token,target);
 const r=e.review(w.token,`Save ${title}`,'Keep it discoverable.',[],key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved.',key());
 return page;
}
/** A started memory scribe that has read nothing yet. */
function fresh(e:Engine,memoir:string,required:string[]=[]) {
 const t=fixtureScribe(e,memoir,{assignment:'Integrate supplied fictional evidence and report the outcome.',required},key());
 return e.tasks.start(t.task,key(),key());
}
const refusal=(run:()=>unknown,code:string)=>{
 try{run();}catch(error){assert.ok(error instanceof MemoirError);assert.equal(error.code,code);return JSON.parse(error.message);}
 assert.fail(`expected ${code}`);
};
const ids=(list:{id:string}[])=>list.map(p=>p.id);
/** Pages as a worker's tools name them. */
const pages=(list:{page:string}[])=>list.map(p=>p.page);

test('one refusal names preparation and workers explicitly read each chosen page',async()=>{
 const {e,m}=setup();try{
  const labels=seed(e,m.memoir,m.index,'Labels','Labels explain the shipping marks.');
  const shipping=seed(e,m.memoir,m.index,'Shipping','Shipping uses the labelled crates.',labels);
  // The task requires Shipping, whose canonical parent is Labels.
  const s=fresh(e,m.memoir,[shipping]);
  const system=ids(e.preparationStatus(s.token,s.entry));

  // One refusal names the system teaching and the page's own preparation together
  // (it used to name the system teaching only, then refuse again).
  const read=refusal(()=>e.read(s.token,shipping),'system_preparation');
  assert.deepEqual(ids(read.missing),[...system,m.index,labels]);
  assert.equal(read.nextRead.arguments.page,system[0]);assert.match(read.message,/every page still needed/);
  // An operation needing the task's required pages names those too, after the
  // system teaching, without any separate legacy writing-guidance memoir.
  const find=refusal(()=>e.find(s.token,m.memoir,'labels'),'system_preparation');
  assert.deepEqual(ids(find.missing),[...system,m.index,labels,shipping]);

  // The sealed tool names every missing page without supplying any body.
  const tools=workerTools(e,s.token,'report');
  const run=async(page:string)=>JSON.parse(((await tools.find(t=>t.name==='read')!.execute(key(),scriptedNames(e,m.memoir,{page}) as any)).content[0] as {type:'text';text:string}).text);
  await assert.rejects(run(shipping),error=>{assert.equal((error as any).code,'system_preparation');assert.ok(!String(error).includes('Labels explain'));return true;});
  for(const page of [...system,m.index,labels]){const out=await run(page);assert.equal(out.page,scriptedNames(e,m.memoir,page));assert.equal(out.deliveredPreparation,undefined);}
  const delivered=await run(shipping);assert.equal(delivered.page,'shipping');assert.equal(delivered.deliveredPreparation,undefined);

  // Other writers add Packing to the index and revise Labels: the refusal marks both
  // changed, and read redelivers just those two.
  seed(e,m.memoir,m.index,'Packing','Packing follows the labels.');
  const w=worker(e,m.memoir);prepare(e,w.token,labels);e.prepareEdit(w.token,labels);
  e.draft(w.token,labels,markdown('Labels',e.page(labels).body.replace('shipping marks.','shipping marks and their colours.')),key());
  const r=e.review(w.token,'Add colours','Colours were confirmed.',[],key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved.',key());
  const stale=e.read(s.token,shipping);assert.equal(stale.status,'withheld');
  const size=(page:string)=>proseLength(e.store.get(page)!.data.body);
  assert.deepEqual(stale.missing,[{id:m.index,title:'Index',changed:true,proseCharacters:size(m.index)},{id:labels,title:'Labels',changed:true,proseCharacters:size(labels)}]);
  assert.deepEqual(pages((await run(shipping)).missing),['index','labels']);
  for(const page of [m.index,labels,shipping])assert.equal((await run(page)).page,scriptedNames(e,m.memoir,page));
 }finally{e.close();}
});

test('a missing-preparation result lists sizes without reading or crediting any page',async()=>{
 const {e,m}=setup();try{
  const labels=seed(e,m.memoir,m.index,'Labels','Labels explain the shipping marks.');
  const shipping=seed(e,m.memoir,m.index,'Shipping','Shipping uses the labelled crates.',labels);
  const s=fresh(e,m.memoir);prepare(e,s.token,s.entry);
  // A delivery check that admits single pages only.
  const tools=workerTools(e,s.token,'report',(_name,_call,result)=>{if(result.content[0].text.includes('deliveredPreparation'))fail('delivery_too_large',{});});
  const out=JSON.parse(((await tools.find(t=>t.name==='read')!.execute(key(),{page:'shipping'} as any)).content[0] as {type:'text';text:string}).text);
  assert.equal(out.status,'withheld');assert.deepEqual(pages(out.missing),['index','labels']);
  // Sizes let the reader plan the remaining delivery before reading on (#357).
  const size=(page:string)=>proseLength(e.store.get(page)!.data.body);
  assert.deepEqual(out.missing.map((p:any)=>p.proseCharacters),[size(m.index),size(labels)]);
  assert.deepEqual(out.remainingDelivery,{pages:3,proseCharacters:size(m.index)+size(labels)+size(shipping)});
  assert.deepEqual(e.preparationStatus(s.token,shipping).map(p=>p.proseCharacters),[m.index,labels,shipping].map(size));
  // The refused combined delivery left no credit behind.
  assert.deepEqual(e.preparationStatus(s.token,shipping).map(p=>p.delivered),[false,false,false]);
 }finally{e.close();}
});
