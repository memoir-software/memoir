import {readSequentially} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {workerTools} from '../src/runner.ts';
import {setup as legacySetup,worker,prepare,markdown,workshopMarkdown,source as admit} from './helpers.ts';
import {proseLength} from '../src/pages.ts';
import {setupUnit as setup} from './native-helpers.ts';
const key=()=>crypto.randomUUID();
function seed(e:Engine,memoir:string,index:string,title='Care findings',parent=index) {
 const w=worker(e,memoir);prepare(e,w.token,parent);if(e.store.unit)e.prepareEdit(w.token,parent);
 const page=e.draft(w.token,null,workshopMarkdown(title,'A retained care finding explains a previous investigation.'),key()).page;
 const parentPage=e.page(parent);
 const render=parent===index&&!parentPage.links.length?workshopMarkdown:markdown;
 e.draft(w.token,parent,render(parentPage.title,parentPage.body+`\n\n[[${title.toLowerCase().replaceAll(' ','-')}]] explains the investigation.`),key());
 if(e.store.unit)for(const target of [parent,page])e.prepareEdit(w.token,target);
 const r=e.review(w.token,'Save findings','Keep the investigation discoverable.',[],key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved.',key());
 return page;
}
test('ordinary bridge and internal tools follow displayed links; preparation still withholds dependencies',async()=>{
 const {e,m,a}=setup();try{
  const requirement=seed(e,m.memoir,m.index,'Orientation');
  const child=seed(e,m.memoir,m.index,'Care findings',requirement);
  const b=new MemoryBridge(e,a.token),call=(context:string,name:string,args:any)=>{
   args={memoir:'memoir',...args};if(typeof args.page==='string'){const p=e.store.get(args.page);if(p?.kind==='page'){args.page=p.data.name;if(p.memoir==='system')args.memoir='system';}}
   const out=b.call(name,args,context,key()),text=out.content[0].text;
   return name==='read'&&!out.isError&&text.startsWith('# ')?{status:'delivered',markdown:text}:JSON.parse(text.split('\n')[0]);
  };
  for(const page of ['index','external'])call('main','read',{memoir:'system',page});
  const index=call('main','read',{page:m.index});assert.match(index.markdown,/\[\[orientation\]\]/);
  const writes=e.store.writes;
  const plan=call('main','preparation',{page:'care-findings'});
  assert.equal(plan.at(-1).page,'care-findings');assert.equal(e.store.writes,writes);
  assert.equal(plan.at(-1).proseCharacters,proseLength(e.store.get(child)!.data.body),'Sizes give a breadcrumb before a deep read (#357).');
  const missing=call('main','read',{page:'care-findings'});assert.equal(missing.status,'withheld');
  // The outside list keeps each page's size, the page it prepares and the total still to deliver.
  const size=(page:string)=>proseLength(e.store.get(page)!.data.body);
  assert.deepEqual(missing.missing,[{memoir:'memoir',page:'orientation',proseCharacters:size(requirement),because:{relation:'parent',of:'care-findings'}}]);
  assert.deepEqual(missing.remainingDelivery,{pages:2,proseCharacters:size(requirement)+size(child)});
  assert.match(call('main','read',{page:'orientation'}).markdown,/# memoir \/ orientation/);
  assert.match(call('main','read',{page:'care-findings'}).markdown,/# memoir \/ care-findings/);
  assert.equal(call('helper','read',{page:'care-findings'}).error,'system_preparation');
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);
  const tools=workerTools(e,w.token),run=async(name:string,page:string)=>JSON.parse(((await tools.find(t=>t.name===name)!.execute(key(),{page} as any)).content[0] as {type:'text';text:string}).text);
  assert.equal((await run('preparation','[[care-findings]]')).at(-1).page,'care-findings');
  // The engine's single-page read still withholds and names the canonical ancestor.
  assert.deepEqual((e.read(w.token,child) as any).missing.map((p:any)=>p.id),[requirement]);
  const read=await run('read','care-findings');
  assert.equal(read.status,'withheld');assert.deepEqual(read.missing.map((p:any)=>p.page),['orientation']);
  await run('read','orientation');assert.equal((await run('read','care-findings')).page,'care-findings');
 }finally{e.close();}
});
test('current name lookup ignores stale observed bindings and survives reopening',()=>{
 const f=setup();let e=f.e;try{
  const child=seed(e,f.m.memoir,f.m.index);prepare(e,f.s.token,f.m.index);
  const ledger=e.store.get(`${f.s.session}:links:${f.m.index}`)!;delete ledger.data.observed;e.store.put(ledger);
  assert.equal(e.read(f.s.token,'care-findings').id,child);
  assert.equal(e.read(f.s.token,child).id,child);
  for(let i=0;i<4;i++)e.read(f.s.token,f.m.index);
  assert.equal(e.store.get(ledger.id)!.data.observed.length,1);
  e.close();e=new Engine(f.path,undefined,{unit:f.unit});assert.equal(e.read(f.s.token,'[[care-findings]]').id,child);
  const fresh=e.contexts.open(f.a.token,key());prepare(e,fresh.token,fresh.entry);assert.equal(e.read(fresh.token,'care-findings').status,'withheld');
 }finally{e.close();}
});


test('immutable system pages use current qualified names without resolving illustrative names',()=>{
 const f=setup();try{
  // Use a separate installation since teaching replacement is an administrative operation.
  const {e,m}=legacySetup(undefined,{systemPages:loadSystem()}),a=e.createAccount(m.memoir,'Reader'),s=e.contexts.open(a.token,key());try{
   e.read(s.token,'sys_index');assert.equal(readSequentially(e,s.token,'[[system:external]]').id,'sys_external');
   assert.throws(()=>e.read(s.token,'[[page-name]]'),{code:'unavailable'});
  }finally{e.close();}
 }finally{f.e.close();}
});


test('stripped source definitions do not supply hidden navigation bindings, including repeated visible spellings',()=>{
 const {e,m,s}=setup();try{
  const target=seed(e,m.memoir,m.index),other=seed(e,m.memoir,m.index,'Other');
  const source=admit(e,s.token,'Fictional testimony','Care is useful.',m.memoir);
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);prepare(e,w.token,target);prepare(e,w.token,other);e.prepareEdit(w.token,m.index);
  e.draft(w.token,m.index,workshopMarkdown('Index',`This memoir preserves care testimony.[^1]\n\n[[care-findings]] explains care.\n[[other]] explains another subject.\n\n[^1]: ${source} → [[other]] is supporting commentary.`),key());
  const r=e.review(w.token,'Add evidence','Keep the existing graph and source.',[source],key());e.publish(w.token,r.token,key());
  // A retained representation can have equal spellings for different stable
  // targets after cross-memoir cosmetic renames. Keep its occurrence bindings.
  const stored=e.store.get(m.index)!;stored.data.body=stored.data.body.replace(`→ [[other]] is supporting`, '→ [[care-findings]] is supporting');e.store.put(stored);
  const delivered=e.read(s.token,m.index);assert.doesNotMatch(delivered.markdown!,/supporting commentary/);
  assert.equal(e.read(s.token,'[[care-findings]]').id,target);
  assert.deepEqual(e.store.get(`${s.session}:links:${m.index}`)!.data.observed,[['care-findings',target],['other',other]]);
  const internal=worker(e,m.memoir);prepare(e,internal.token,m.index);
  assert.equal(e.read(internal.token,'care-findings').id,target);
 }finally{e.close();}
});

test('withheld page bodies supply neither nested link bindings nor current reading credit',()=>{
 const {e,m,s}=setup();try{
  const orientation=seed(e,m.memoir,m.index,'Orientation'),w=worker(e,m.memoir);prepare(e,w.token,orientation);e.prepareEdit(w.token,orientation);
  const leaf=e.draft(w.token,null,workshopMarkdown('Deep finding','A useful result belongs below the care narrative.'),key()).page;
  const child=e.draft(w.token,null,workshopMarkdown('Care','Care needs orientation before its detailed findings.\n\n[[deep-finding]] explains the result.'),key()).page;
  e.draft(w.token,orientation,markdown('Orientation',e.page(orientation).body+'\n\n[[care]] explains care.'),key());
  for(const target of [orientation,child,leaf])e.prepareEdit(w.token,target);
  const r=e.review(w.token,'Retain findings','Keep the useful contextual path.',[],key());e.publish(w.token,r.token,key());
  prepare(e,s.token,m.index);assert.equal(e.read(s.token,'care').status,'withheld');
  assert.equal(e.read(s.token,'deep-finding').status,'withheld');
  assert.equal(e.preparationStatus(s.token,child).at(-1)!.delivered,false);
  e.read(s.token,'orientation');e.read(s.token,'care');assert.equal(e.read(s.token,'[[deep-finding]]').id,leaf);
 }finally{e.close();}
});
