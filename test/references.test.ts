import test from 'node:test';
import assert from 'node:assert/strict';
import {shortHandles} from '../src/handles.ts';
import {setup,worker,prepare,commissioned,workshopMarkdown,source as admit} from './helpers.ts';
import {MemoirError,digest} from '../src/store.ts';
import {workerTools} from '../src/runner.ts';
import {CITED_MORE_SAVED,CITED_MORE_SAVED_RETIRING} from '../src/refusals.ts';
const error=(code:string)=>(e:unknown)=>e instanceof MemoirError&&e.code===code;

test('an ordinary reader follows a delivered footnote to its whole source; fresh and stale contexts cannot reuse it',()=>{
 const {e,m,a,s}=setup();try{
  const source={source:admit(e,s.token,'Venue instructions','Deliveries must finish by 17:00.',m.memoir)};
  const save=(body:string,key:string)=>{
   const w=worker(e,m.memoir);prepare(e,w.token,m.index);
   e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,workshopMarkdown('Index',body),key);
   const r=e.review(w.token,'Preserve instructions','Retain the venue instructions.',[source.source],key+'r');
   e.publish(w.token,r.token,key+'p');
  };
  save(`The venue instructions require deliveries to finish by 17:00.[^venue]\n\n[^venue]: ${source.source} Venue instructions.`,'first');
  const delivered=e.read(s.token,m.index);assert.equal(delivered.status,'delivered');
  assert.doesNotMatch(delivered.markdown!,new RegExp(source.source));
  const cited=e.sourceReadReference(s.token,m.index,'venue',delivered.revision!);
  assert.equal(cited.source.id,source.source);assert.equal(cited.source.content,'Deliveries must finish by 17:00.');
  assert.throws(()=>e.sourceReadReference(s.token,m.index,'absent',delivered.revision!),error('reference_unavailable'));
  const fresh=e.contexts.open(a.token,'fresh');prepare(e,fresh.token,fresh.entry);
  // The refusal names the unread page, which this reader may read, and how to read it (#466).
  assert.throws(()=>e.sourceReadReference(fresh.token,m.index,'venue',delivered.revision!),(failure:unknown)=>{
   assert.ok(error('reference_preparation')(failure));const detail=JSON.parse((failure as Error).message);
   assert.deepEqual(detail.missing,[{id:m.index,title:'Index'}]);assert.deepEqual(detail.nextRead,{operation:'read',arguments:{page:m.index}});
   assert.equal(detail.page,m.index);assert.doesNotMatch((failure as Error).message,new RegExp(source.source));return true;});
  save(`The venue instructions require deliveries to finish by 17:00.[^deadline]\n\n[^deadline]: ${source.source} Venue instructions.`,'second');
  assert.throws(()=>e.sourceReadReference(s.token,m.index,'venue',delivered.revision!),error('stale_reference'));
  const updated=e.read(s.token,m.index);
  assert.equal(e.sourceReadReference(s.token,m.index,'deadline',updated.revision!).source.id,source.source);
 }finally{e.close();}
});

test('reference lookup refuses inaccessible pages and newly revoked preparation without exposing source data',()=>{
 const {e,m,s}=setup();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);
  const source={source:admit(e,s.token,'Fictional record','Complete retained testimony.',m.memoir)};
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const p=e.draft(w.token,null,workshopMarkdown('Detail',`The record supplies testimony.[^1]\n\n[^1]: ${source.source}`),'detail');
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,workshopMarkdown('Index',`This memoir preserves workshop testimony.\n\n[[${p.page}]] explains the record.`),'root');
  e.prepareEdit(w.token,p.page);const r=e.review(w.token,'Retain record','Keep a discoverable source route.',[source.source],'r');e.publish(w.token,r.token,'p');
  const a=e.createAccount(m.memoir,'Reader');const reader=e.contexts.open(a.token,'reader');prepare(e,reader.token,reader.entry);prepare(e,reader.token,p.page);
  const delivered=e.read(reader.token,p.page);
  assert.equal(e.sourceReadReference(reader.token,p.page,'1',delivered.revision!).source.id,source.source);
  e.revokeCredential(a.account);
  assert.throws(()=>e.sourceReadReference(reader.token,p.page,'1',delivered.revision!),error('unavailable'));
  assert.throws(()=>e.sourceReadReference(reader.token,'nonexistent','1','revision'),error('unavailable'));
 }finally{e.close();}
});

test('adjacent footnotes preserve both source routes through repair and publication',()=>{
 const {e,m,s}=setup();try{
 const deadline={source:admit(e,s.token,'Delivery instructions','Deliveries end at 17:00.',m.memoir)};
 const venue={source:admit(e,s.token,'Venue clarification','Cedar Gallery is the booked venue.',m.memoir)};
 const w=worker(e,m.memoir);prepare(e,w.token,m.index);
 const text=`The exhibition is at Cedar Gallery.[^venue] Deliveries end at 17:00.[^delivery]\n\n[^venue]: ${venue.source}\n[^delivery]: ${deadline.source}`;
 e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,workshopMarkdown('Index',text),'draft');
 const reviewsBefore=e.store.list('review').length;
 assert.throws(()=>e.review(w.token,'Clarify venue','Keep both sources.',[venue.source],'missing'),failure=>{
  assert.ok(failure instanceof MemoirError);assert.equal(failure.code,'commit_evidence');const detail=JSON.parse(failure.message);
  assert.equal(detail.reviewCreated,false);assert.equal(detail.error,'commit_evidence');assert.equal(detail.page,m.index);
  assert.equal(detail.reference,'delivery');assert.equal(detail.source,deadline.source);assert.equal(detail.token,undefined);
  assert.deepEqual(detail.next,{operation:'source_read',arguments:{source:deadline.source}});assert.match(detail.message,/No publication review was created/);return true;
 });
 assert.equal(e.store.list('review').length,reviewsBefore);
 assert.throws(()=>e.publish(w.token,'commit_evidence','bogus-token'),failure=>{
  assert.ok(failure instanceof MemoirError);const detail=JSON.parse(failure.message);assert.equal(detail.error,'unavailable');assert.equal(detail.publicationCreated,false);assert.equal(detail.next.operation,'publication_review');assert.equal(detail.token,undefined);return true;
 });
 const r=e.review(w.token,'Clarify venue','Keep both sources.',[venue.source,deadline.source],'review');e.publish(w.token,r.token,'publish');
 const p=e.read(s.token,m.index);
 assert.equal(e.sourceReadReference(s.token,m.index,'venue',p.revision!).source.content,'Cedar Gallery is the booked venue.');
 assert.equal(e.sourceReadReference(s.token,m.index,'delivery',p.revision!).source.content,'Deliveries end at 17:00.');
 assert.doesNotMatch(p.markdown!,/\[\^(venue|delivery)\]:/);
 }finally{e.close();}
});

test('creation receipt supplies a usable name without changing or publishing the parent',()=>{
 const {e,m}=setup();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);const before=structuredClone(e.store.get(m.index));
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const created=e.draft(w.token,null,workshopMarkdown('Tool care','Tool care explains how to choose maintenance.'),'new-care');
  assert.equal(created.name,'tool-care');assert.equal(created.title,'Tool care');assert.equal(created.status,'draft');
  assert.match(created.next!,/canonical link/);assert.match(created.next!,/reason to visit/);
  assert.deepEqual(e.store.get(m.index),before);assert.equal(e.store.get(created.page),undefined);
  e.prepareEdit(w.token,m.index);const edited=e.draft(w.token,m.index,workshopMarkdown('Index',before!.data.body+'\n\nFor choosing maintenance, [['+created.name+']] explains the care options.'),'link');
  assert.equal(edited.next,undefined);assert.equal(edited.name,undefined);
  e.prepareEdit(w.token,created.page);const review=e.review(w.token,'Add useful tool-care route','Give new readers a reason to explore tool care.',[],'review');e.publish(w.token,review.token,'publish');
  assert.equal(e.store.get(m.index)!.data.links[0].target,created.page);
 }finally{e.close();}
});


test('publication evidence diagnostics do not expose a foreign source',()=>{
 const {e,m,s}=setup();try{
  const other={memoir:m.editor},source=admit(e,s.token,'Private description canary','Private complete source content.',m.editor);
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);const before=e.store.list('review').length;
  assert.throws(()=>{e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,workshopMarkdown('Index',`Unsupported foreign citation.[^private]\n\n[^private]: ${source}`),'foreign');e.review(w.token,'Foreign','Must refuse without diagnostic details.',[],'review');},failure=>{
   assert.ok(failure instanceof MemoirError);assert.equal(failure.code,'source_audience');
   // Refused when cited. It names where the writer cited it and echoes the writer's own ID, nothing about the source.
   const detail=JSON.parse(failure.message);assert.equal(detail.page,m.index);assert.equal(detail.reference,'private');assert.equal(detail.source,source);
   assert.doesNotMatch(JSON.stringify({...detail,source:''}),new RegExp(source+'|Private description canary|'+other.memoir));return true;
  });assert.equal(e.store.list('review').length,before);
 }finally{e.close();}
});


test('unknown and another context publication reviews have the same safe refusal',()=>{
 const {e,m}=setup();try{
  const first=worker(e,m.memoir);prepare(e,first.token,m.index);e.prepareEdit(first.token,m.index);e.draft(first.token,m.index,workshopMarkdown('Index','A fictional retained note.'),'draft');const review=e.review(first.token,'Retain','A fictional note.',[],'review');
  const second=worker(e,m.memoir);prepare(e,second.token,m.index);const before=e.store.list('publication').length;
  const refusal=(id:string,key:string)=>{try{e.publish(second.token,id,key);assert.fail('Expected refusal');}catch(error){assert.ok(error instanceof MemoirError);assert.equal(error.code,'unavailable');return error.message;}};
  const unknown=refusal('commit_evidence','unknown'),foreign=refusal(review.token,'foreign');assert.equal(foreign,unknown);assert.doesNotMatch(foreign,new RegExp(review.token));assert.equal(e.store.list('publication').length,before);assert.equal(e.store.get(review.token)!.state,'active');
 }finally{e.close();}
});

test('evidence is required only for sources cited more often, and every missing source is named at once',()=>{
 const {e,m,s}=setup();try{
  const venue=admit(e,s.token,'Venue clarification','Cedar Gallery is the booked venue.',m.memoir);
  const deadline=admit(e,s.token,'Delivery instructions','Deliveries end at 17:00.',m.memoir);
  const defs=`[^venue]: ${venue}\n[^delivery]: ${deadline}`;
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);
  e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,workshopMarkdown('Index',`The exhibition is at Cedar Gallery.[^venue] Deliveries end at 17:00.[^delivery]\n\n${defs}`),'seed');
  e.publish(seed.token,e.review(seed.token,'Seed','Seed.',[venue,deadline],'seed-review').token,'seed-publish');e.tasks.finish(seed.token,'success','Seeded.','seed-finish');
  // Rewording and splitting keep every count: no evidence, no warning.
  const reword=worker(e,m.memoir);prepare(e,reword.token,m.index);
  const reworded=`Read this before visiting. Cedar Gallery hosts the exhibition.[^venue]\n\nDeliveries must end at 17:00.[^delivery]`;
  e.prepareEdit(reword.token,m.index);e.draft(reword.token,m.index,workshopMarkdown('Index',`${reworded}\n\n${defs}`),'reword');
  const r=e.review(reword.token,'Reword','Reword.',[],'reword-review');
  assert.deepEqual(r.warnings,[],'A reworded sentence that keeps its citation is not lost evidence.');
  e.publish(reword.token,r.token,'reword-publish');e.tasks.finish(reword.token,'success','Reworded.','reword-finish');
  // Citing both sources again for new claims needs both, named in one refusal.
  const add=worker(e,m.memoir);prepare(e,add.token,m.index);
  e.prepareEdit(add.token,m.index);e.draft(add.token,m.index,workshopMarkdown('Index',`${reworded}\n\nThe gallery opens at nine.[^venue] Late deliveries are refused.[^delivery]\n\n${defs}`),'add');
  assert.throws(()=>e.review(add.token,'Add','Add.',[],'add-review'),failure=>{
   assert.ok(failure instanceof MemoirError);assert.equal(failure.code,'commit_evidence');const detail=JSON.parse(failure.message);
   assert.deepEqual(detail.missing,[venue,deadline]);assert.equal(detail.source,venue);assert.deepEqual(detail.passages.map((p:any)=>[p.source,p.references]),[[venue,['venue']],[deadline,['delivery']]],'Only the new citations are shown; the preserved ones are omitted.');return true;
  });
  assert.deepEqual(e.review(add.token,'Add','Add.',[venue,deadline],'add-review-2').warnings,[]);
 }finally{e.close();}
});

// The save reports what the review enforces: one computation (Engine.citedMoreOften).
const uuid=()=>crypto.randomUUID();
/** The detail of a refused call. */
function refused(f:()=>unknown,code:string){
 try{f();}catch(failure){assert.ok(failure instanceof MemoirError,String(failure));assert.equal(failure.code,code,failure.message);return JSON.parse(failure.message);}
 assert.fail(`Expected ${code}`);
}
/** A published Index citing a venue and a delivery source once each, with a
 * published child page that cites nothing, and three more retained sources. */
function cited(){
 const f=setup(),{e,m,s}=f;
 const venue=admit(e,s.token,'Venue clarification','Cedar Gallery is the booked venue.',m.memoir);
 const deadline=admit(e,s.token,'Delivery instructions','Deliveries end at 17:00.',m.memoir);
 const hours=admit(e,s.token,'Opening hours','The gallery opens at nine.',m.memoir);
 const defs=`[^venue]: ${venue}\n[^delivery]: ${deadline}`;
 const index=(body:string,more='')=>workshopMarkdown('Index',`${body}\n\n[[storage]] explains where crates wait.\n\n${defs}${more}`);
 const storage=(body:string)=>workshopMarkdown('Storage',body);
 const published='The exhibition is at Cedar Gallery.[^venue]\n\nDeliveries end at 17:00.[^delivery]';
 const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);
 const child=e.draft(seed.token,null,storage('Crates wait in the east corridor.'),uuid()).page;
 e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,index(published),uuid());e.prepareEdit(seed.token,child);
 e.publish(seed.token,e.review(seed.token,'Seed','Seed.',[venue,deadline],uuid()).token,uuid());e.tasks.finish(seed.token,'success','Seeded.',uuid());
 const writer=()=>{const w=worker(e,m.memoir);prepare(e,w.token,m.index);prepare(e,w.token,child);e.prepareEdit(w.token,m.index);e.prepareEdit(w.token,child);return w;};
 return {...f,venue,deadline,hours,defs,index,storage,published,child,writer};
}

test('a save lists every source its writer\'s drafts cite more often, and the review requires exactly that list',()=>{
 const f=cited(),{e,m,venue,deadline,hours,index}=f;try{
  const w=f.writer(),save=(body:string,more='')=>e.draft(w.token,m.index,index(body,more),uuid());
  // Rewording keeps every count: the save adds nothing.
  const reworded='Read this before visiting. Cedar Gallery hosts the exhibition.[^venue]\n\nDeliveries must end at 17:00.[^delivery]';
  assert.equal('citedMoreOften' in save(reworded),false,'No source gained a citation.');
  // One more marker on one page is a gain, although no text moved between pages.
  const second=save(`${reworded}\n\nThe gallery opens at nine.[^venue]`);
  assert.deepEqual(second.citedMoreOften!.sources,[venue]);assert.equal(second.citedMoreOften!.more,undefined);
  assert.equal(second.citedMoreOften!.message,'Your current drafts cite these sources more often than the published pages they replace; publication_review needs each in sources. Readers get full titles and texts. A citation moved between pages is listed until both pages are saved.');
  assert.equal(second.citedMoreOften!.message,CITED_MORE_SAVED,'A scribe cannot stage a retirement and is not told of one.');
  // The field states a fact and what the review needs. A second marker can be
  // correct citing: no save calls one a mistake or advises removing it.
  assert.doesNotMatch(JSON.stringify(second),/warning|refuse|problem|accident|mistake|duplicat|remov|extra/i);
  // A source no published page cites is a gain too.
  const third=save(`${reworded}\n\nThe gallery opens at nine.[^venue] Doors close at six.[^hours]`,`\n[^hours]: ${hours}`);
  assert.deepEqual(third.citedMoreOften!.sources,[venue,hours]);
  // Parity: with no sources, the refusal's missing is the save's list.
  const none=refused(()=>e.review(w.token,'Add','Add.',[],uuid()),'commit_evidence');
  assert.deepEqual(none.missing,third.citedMoreOften!.sources);assert.equal(none.reviewCreated,false);
  assert.ok(none.message.includes('publication_review needs each such source in sources. A marker duplicated by mistake can be removed instead.'),'Only the refusal mentions a mistaken duplicate.');
  // The sources argument is the review's own part of the answer.
  assert.deepEqual(refused(()=>e.review(w.token,'Add','Add.',[venue],uuid()),'commit_evidence').missing,[hours]);
  assert.deepEqual(refused(()=>e.review(w.token,'Add','Add.',[deadline],uuid()),'commit_evidence').missing,[venue,hours]);
  // Removing the extra markers removes the field, and the review asks for nothing.
  assert.equal('citedMoreOften' in save(reworded),false);
  assert.deepEqual(e.review(w.token,'Reword','Reword.',[],uuid()).warnings,[]);
 }finally{e.close();}
});

test('moving a cited passage between two drafted pages is listed until the second save, and a revert says what it brings back',()=>{
 const f=cited(),{e,m,venue,index,storage,child}=f;try{
  const w=f.writer(),moved='Deliveries end at 17:00.[^delivery]';
  // The destination is saved first: both pages cite the venue until the origin is saved.
  const destination=e.draft(w.token,child,storage(`Crates wait in the east corridor.\n\nThe exhibition is at Cedar Gallery.[^venue]\n\n[^venue]: ${venue}`),uuid());
  assert.deepEqual(destination.citedMoreOften!.sources,[venue]);
  const origin=e.draft(w.token,m.index,index(moved),uuid());
  assert.equal('citedMoreOften' in origin,false,'The move is complete: every count is as published.');
  assert.deepEqual(e.review(w.token,'Move','Move the venue beside storage.',[],uuid()).warnings,[]);
  // Reverting the origin restores its published citation beside the moved one.
  const reverted=e.revertDraft(w.token,m.index,uuid());
  assert.equal(reverted.status,'reverted');assert.deepEqual(reverted.citedMoreOften!.sources,[venue]);
  assert.deepEqual(refused(()=>e.review(w.token,'Move','Move the venue beside storage.',[],uuid()),'commit_evidence').missing,reverted.citedMoreOften!.sources);
  assert.deepEqual(e.revertDraft(w.token,child,uuid()),{page:child,status:'reverted'});
 }finally{e.close();}
});

test('a save counts every current draft of its writer, not only the page it saves',()=>{
 const f=cited(),{e,m,venue,index,storage,child}=f;try{
  const w=f.writer();
  // The child gains a marker for a source the published Index already cites.
  const first=e.draft(w.token,child,storage(`Crates wait in the east corridor beside the gallery.[^venue]\n\n[^venue]: ${venue}`),uuid());
  assert.deepEqual(first.citedMoreOften!.sources,[venue]);
  // The Index is then reworded and keeps its two markers: its own counts are
  // as published, and its save, whole or by passage, still names the child's gain.
  const second=e.draft(w.token,m.index,index('Cedar Gallery hosts the exhibition.[^venue]\n\nDeliveries must end at 17:00.[^delivery]'),uuid());
  assert.deepEqual(second.citedMoreOften,first.citedMoreOften);
  const third=e.draftEdit(w.token,m.index,second.revision,[{old:'Deliveries must end',new:'Deliveries end'}],uuid());
  assert.deepEqual(third.citedMoreOften,first.citedMoreOften);
  assert.deepEqual(refused(()=>e.review(w.token,'Cite','Cite the venue beside storage.',[],uuid()),'commit_evidence').missing,third.citedMoreOften!.sources);
  // Reverting the child's draft leaves the reworded Index alone: nothing gained.
  assert.deepEqual(e.revertDraft(w.token,child,uuid()),{page:child,status:'reverted'});
  assert.deepEqual(e.review(w.token,'Reword','Reword.',[],uuid()).warnings,[]);
 }finally{e.close();}
});

test('a save names at most eight sources cited more often and counts the rest; a worker reads them as the refusal\'s handles',async()=>{
 const f=cited(),{e,m,s,index,published}=f;try{
  const w=f.writer(),tools=workerTools(e,w.token,'report'),call=async(name:string,args:object)=>JSON.parse(((await tools.find(t=>t.name===name)!.execute(uuid(),args)).content[0] as any).text);
  const added=Array.from({length:10},(_,i)=>admit(e,s.token,`Fictional note ${i}`,`Fictional observation ${i}.`,m.memoir)),handle=(source:string)=>shortHandles(e.store,source);
  const body=`${published}\n\n${added.map((_,i)=>`Fictional observation ${i}.[^n${i}]`).join(' ')}`;
  const more=added.map((source,i)=>`\n[^n${i}]: ${handle(source)}`).join('');
  const markdown=index(body,more).replace(f.venue,handle(f.venue)).replace(f.deadline,handle(f.deadline));
  const saved=await call('draft_write',{page:'index',markdown});
  assert.equal(saved.status,'draft');assert.deepEqual(saved.citedMoreOften.sources,added.slice(0,8).map(handle),'A worker reads handles, never source IDs.');
  assert.equal(saved.citedMoreOften.more,2);assert.ok(JSON.stringify({citedMoreOften:saved.citedMoreOften}).length<500);
  const next=saved.citedMoreOften.next;
  assert.deepEqual(next,{operation:'draft_list',arguments:{citedMoreOften:8,version:handle(digest(JSON.stringify(added)))}});
  assert.match(next.arguments.version,/^v-[a-z0-9]{6}$/);
  assert.deepEqual(await call(next.operation,next.arguments),{citedMoreOften:{sources:added.slice(8).map(handle)},readingCredit:false});
  assert.doesNotMatch(JSON.stringify(saved),/s_[0-9a-f]{32}/);
  // The same sources, presented the same way, are the refusal's missing.
  const review=tools.find(t=>t.name==='publication_review')!;
  const refusal=await review.execute(uuid(),{summary:'Add notes',explanation:'Add fictional notes.',sources:[]}).then(()=>assert.fail('Expected commit_evidence'),(failure:unknown)=>{assert.ok(failure instanceof MemoirError);assert.equal(failure.code,'commit_evidence');return JSON.parse(failure.message);});
  assert.deepEqual(refusal.missing,added.map(handle));
  assert.deepEqual(refusal.missing.slice(0,8),saved.citedMoreOften.sources);assert.equal(refusal.missing.length,8+saved.citedMoreOften.more);
  // The engine's own result, before presentation, holds the same bounded list.
  const direct=e.draft(w.token,m.index,index(body,added.map((source,i)=>`\n[^n${i}]: ${source}`).join('')),uuid());
  assert.deepEqual(direct.citedMoreOften,{sources:added.slice(0,8),more:2,message:direct.citedMoreOften!.message,next:{operation:'draft_list',arguments:{citedMoreOften:8,version:digest(JSON.stringify(added))}}});
  // An edit that drops two markers is one more save: the list is the current one.
  const edited=await call('draft_edit',{page:'index',revision:handle(direct.revision),edits:[{old:' Fictional observation 8.[^n8] Fictional observation 9.[^n9]',new:''}]});
  assert.deepEqual(edited.citedMoreOften,{sources:added.slice(0,8).map(handle),message:direct.citedMoreOften!.message});
  await assert.rejects(call(next.operation,next.arguments),(err:any)=>{
   assert.equal(err.code,'inspection_changed');assert.deepEqual(JSON.parse(err.message).next,{operation:'draft_list',arguments:{citedMoreOften:0}});return true;
  });
  assert.deepEqual((await call('draft_list',{citedMoreOften:0})).citedMoreOften.sources,edited.citedMoreOften.sources);
 }finally{e.close();}
});

test('a writer follows citation windows before review, keeping other relied-on evidence and every marker',async()=>{
 const f=cited(),{e,m,s,venue,index,published}=f;try{
  const w=f.writer(),tools=workerTools(e,w.token,'report');
  const call=async(name:string,args:object,id=uuid())=>{
   const tool=tools.find(t=>t.name===name)!;
   return JSON.parse(((await tool.execute(id,tool.prepareArguments!(args) as any)).content[0] as any).text);
  };
  const added=Array.from({length:15},(_,i)=>admit(e,s.token,'Note '+i,'Fictional observation '+i+'.',m.memoir));
  const handles=added.map(id=>shortHandles(e.store,id));
  const save=(n:number)=>call('draft_write',{page:'index',markdown:index(published+'\n\n'+handles.slice(0,n).map((_,i)=>`Fictional observation ${i}.[^n${i}]`).join(' '),
   handles.slice(0,n).map((h,i)=>`\n[^n${i}]: ${h}`).join('')).replace(venue,shortHandles(e.store,venue)).replace(f.deadline,shortHandles(e.store,f.deadline))});
  const nine=(await save(9)).citedMoreOften,id=uuid();
  const last=await call(nine.next.operation,nine.next.arguments,id);
  assert.deepEqual(last.citedMoreOften,{sources:[handles[8]]});
  const saved=(await save(15)).citedMoreOften;
  assert.deepEqual(await call(nine.next.operation,nine.next.arguments,id),last,'A replay returns the earlier result.');
  await assert.rejects(call(nine.next.operation,nine.next.arguments),{code:'inspection_changed'});
  await assert.rejects(call('draft_list',{citedMoreOften:8}),{code:'inspection_changed'});
  await assert.rejects(call('draft_list',{citedMoreOften:0,after:'other'}),{code:'invalid_arguments'});
  const peer=worker(e,m.memoir);
  assert.deepEqual(e.draftCitations(peer.token,0).citedMoreOften.sources,[]);
  await assert.rejects(workerTools(e,peer.token,'report').find(t=>t.name==='draft_list')!.execute(uuid(),saved.next.arguments),{code:'inspection_changed'});
  const sources=[...saved.sources];
  for(let next=saved.next;next;){
   const window=(await call(next.operation,{...next.arguments,limit:3})).citedMoreOften;
   assert.ok(window.sources.length>0&&window.sources.length<=3);sources.push(...window.sources);
   assert.equal(window.more??0,added.length-sources.length);
   next=window.next;
  }
  assert.deepEqual(sources,handles);
  for(const source of added)assert.equal(e.store.get(`${w.session}:source:${source}`),undefined);
  assert.deepEqual((await call('draft_list',{})).items.map((i:any)=>i.page),['index']);
  const relied=shortHandles(e.store,venue);
  for(const source of [relied,...sources])await call('source_read',{source});
  const review=await call('publication_review',{summary:'Observations',explanation:'Retain the venue and new observations.',sources:[relied,...sources]});
  assert.deepEqual(review.warnings,[]);
  if(review.candidate[0].inspectionRequired)await call('publication_review_part',{token:review.token,page:'index'});
  assert.equal((await call('publication_commit',{token:review.token})).status,'published');
  const result=e.store.list('publication',{parent:w.task})[0];
  assert.deepEqual(result.data.sources,[venue,...added]);
  assert.equal(e.page(m.index).body.match(/\[\^n\d+\](?!:)/g)?.length,15);
 }finally{e.close();}
});

test('an editor refreshes an equally long but different citation list and keeps ordinary draft discovery',async()=>{
 const f=cited(),{e,m,s,index,published}=f;try{
  const w=commissioned(e,m.memoir,s.token,[m.index]);e.prepareEdit(w.token,m.index);
  const list=workerTools(e,w.token,'editor').find(t=>t.name==='draft_list')!;
  const call=async(args:object)=>JSON.parse(((await list.execute(uuid(),list.prepareArguments!(args) as any)).content[0] as any).text);
  const ids=Array.from({length:10},(_,i)=>admit(e,s.token,'Note '+i,'Note '+i+'.',m.memoir));
  const save=(sources:string[])=>e.draft(w.token,m.index,index(published+'\n\n'+sources.map((_,i)=>`Note ${i}.[^n${i}]`).join(' '),
   sources.map((id,i)=>`\n[^n${i}]: ${id}`).join('')),uuid());
  const first=save(ids.slice(0,9)).citedMoreOften!;
  const next=shortHandles(e.store,first.next);
  assert.ok(JSON.stringify({citedMoreOften:shortHandles(e.store,first)}).length<500);
  assert.deepEqual((await call(next.arguments)).citedMoreOften.sources,[shortHandles(e.store,ids[8])]);
  const revised=[...ids.slice(0,8),ids[9]];
  save(revised);
  await assert.rejects(call(next.arguments),{code:'inspection_changed'});
  assert.deepEqual((await call({citedMoreOften:0})).citedMoreOften.sources,shortHandles(e.store,revised));
  assert.equal((await call({})).items[0].page,'index');
 }finally{e.close();}
});

test('commit_evidence sends a scribe to read only the missing sources its context has not read',()=>{
 const f=cited(),{e,m,s,venue,deadline,hours,index,published}=f;try{
  const w=f.writer();
  e.draft(w.token,m.index,index(`${published}\n\nThe gallery opens at nine.[^venue] Doors close at six.[^hours]`,`\n[^hours]: ${hours}`),uuid());
  const review=()=>refused(()=>e.review(w.token,'Add','Add.',[],uuid()),'commit_evidence');
  // Nothing read here: the first missing source, as before.
  const unread=review();
  assert.deepEqual(unread.next,{operation:'source_read',arguments:{source:venue}});
  const opening='No publication review was created. The proposed pages cite 2 retained sources more often than before, but sources omits them (missing lists them). publication_review needs each such source in sources. A marker duplicated by mistake can be removed instead. ',closing=' Only a successful review returns a token for publication_commit.';
  assert.equal(unread.message,`${opening}Read each, then call publication_review again with all evidence supporting the cited text.${closing}`);
  // One read here: next names the first source still unread.
  e.sourceRead(w.token,venue);const partly=review();
  assert.deepEqual(partly.next,{operation:'source_read',arguments:{source:hours}});
  assert.equal(partly.message,`${opening}Read each one this context has not read (next names the first), then call publication_review again with all evidence supporting the cited text.${closing}`);
  assert.deepEqual(partly.missing,[venue,hours]);assert.equal(partly.source,venue);
  // Every missing source read here: no read is asked for again.
  e.sourceRead(w.token,hours);const read=review();
  assert.deepEqual(read.next,{operation:'publication_review',arguments:{sources:[venue,hours]}});
  assert.equal(read.message,`${opening}This context has read them all: call publication_review again, changing only sources to the list in next.${closing}`);
  // The list in next keeps the sources the call already gave, before the missing ones.
  const given=refused(()=>e.review(w.token,'Add','Add.',[deadline,venue],uuid()),'commit_evidence');
  assert.deepEqual(given.missing,[hours]);assert.deepEqual(given.next,{operation:'publication_review',arguments:{sources:[deadline,venue,hours]}});
  assert.equal(given.message,'No publication review was created. The proposed pages cite a retained source more often than before, but sources omits it (missing lists it). publication_review needs each such source in sources. A marker duplicated by mistake can be removed instead. This context has read it: call publication_review again, changing only sources to the list in next.'+closing);
  assert.deepEqual(refused(()=>e.review(w.token,'Add','Add.',[deadline],uuid()),'commit_evidence').next,{operation:'publication_review',arguments:{sources:[deadline,venue,hours]}});
  for(const detail of [unread,partly,read]){
   assert.equal(detail.error,'commit_evidence');assert.equal(detail.reviewCreated,false);assert.equal(detail.page,m.index);assert.equal(detail.reference,'venue');assert.equal(detail.help,'sys_publish');
   assert.deepEqual(detail.passages.map((p:any)=>[p.source,p.references]),[[venue,['venue']],[hours,['hours']]]);
  }
  // The step it names succeeds.
  assert.deepEqual(e.review(w.token,'Add','Add.',given.next.arguments.sources,uuid()).warnings,[]);
  // An editor's context holds no source read credit: the general step stays.
  const editor=commissioned(e,m.memoir,s.token,[m.index]);e.prepareEdit(editor.token,m.index);e.sourceRead(editor.token,venue);
  const structural=e.draft(editor.token,m.index,index(`${published}\n\nThe gallery opens at nine.[^venue]`),uuid());
  assert.deepEqual(structural.citedMoreOften!.sources,[venue]);
  // An editor can stage a retirement: its save says that one ends the listing too.
  assert.equal(structural.citedMoreOften!.message,'Your current drafts cite these sources more often than the published pages they replace; publication_review needs each in sources. A citation moved between pages is listed until both pages are saved or the page it left is staged for retirement.');
  assert.equal(structural.citedMoreOften!.message,CITED_MORE_SAVED_RETIRING);
  assert.doesNotMatch(JSON.stringify(structural),/warning|refuse|problem|accident|mistake|duplicat|remov|extra/i);
  const general=refused(()=>e.review(editor.token,'Add','Add.',[],uuid()),'commit_evidence');
  assert.deepEqual(general.next,{operation:'source_read',arguments:{source:venue}});
  assert.equal(general.message,'No publication review was created. The proposed pages cite a retained source more often than before, but sources omits it (missing lists it). publication_review needs each such source in sources. A marker duplicated by mistake can be removed instead. Read each, then call publication_review again with all evidence supporting the cited text.'+closing);
 }finally{e.close();}
});

test('a published page with a malformed footnote never makes a save refuse: the count is left to the review',()=>{
 const f=cited(),{e,m,venue,index,published}=f;try{
  // A page published before footnotes were checked, standing in as a fixture.
  e.store.transaction(()=>{const p=e.store.get<any>(m.index)!;p.data={...p.data,body:p.data.body+`\n[^venue]: ${venue}`};e.store.put(p);});
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const saved=e.draft(w.token,m.index,index(`${published}\n\nThe gallery opens at nine.[^venue]`),uuid());
  assert.equal(saved.status,'draft');assert.equal('citedMoreOften' in saved,false,'The count could not be made; the save says nothing rather than refuse.');
  assert.throws(()=>e.draftCitations(w.token,0),error('duplicate_citation'));
  assert.throws(()=>e.review(w.token,'Add','Add.',[venue],uuid()),error('duplicate_citation'));
 }finally{e.close();}
});

// #119: an internal worker, like an outside reader, may omit the revision it read.
test('an internal worker follows a footnote of the page it read without naming the revision',async()=>{
 const {e,m,s}=setup();try{
  const source={source:admit(e,s.token,'Venue instructions','Deliveries must finish by 17:00.',m.memoir)};
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,workshopMarkdown('Index',`Deliveries finish by 17:00.[^venue]\n\n[^venue]: ${source.source}`),'draft');
  const r=e.review(w.token,'Preserve instructions','Retain the venue instructions.',[source.source],'review');e.publish(w.token,r.token,'publish');
  const reader=worker(e,m.memoir);prepare(e,reader.token,m.index);
  const tool=workerTools(e,reader.token).find(t=>t.name==='source_reference')!;
  assert.ok(!(tool.parameters as any).required.includes('revision'));
  const result=await tool.execute('call',{page:'index',reference:'venue'});
  assert.equal(JSON.parse((result.content[0] as any).text).source.id,shortHandles(e.store,source.source));
 }finally{e.close();}
});
