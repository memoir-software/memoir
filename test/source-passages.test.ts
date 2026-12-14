import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {workerTools} from '../src/runner.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {digest,MemoirError,row} from '../src/store.ts';
import {setup,worker,prepare,markdown,source as admit,sendMemory} from './helpers.ts';
const key=()=>crypto.randomUUID();
const deliveryNarrative='Delivery planning depends on distinguishing a supplier’s stated conditions from an organizer’s expectations. A weekday instruction may be useful without establishing whether the same rule applies at the weekend, and a retained account should keep that uncertainty visible. Volunteers use this subject to understand which activity an instruction governs before arranging transport or setup. The attributed statements below preserve the practical conditions that were actually supplied; neither their repetition nor their position in this record turns an unresolved schedule into a confirmed arrangement.';
const archiveNarrative='Workshop instructions can be preserved within larger records whose other entries concern unrelated work. A reader seeking one instruction needs enough context to identify what it governs and to distinguish the original statement from later interpretation. This subject keeps the useful instruction discoverable while the retained source allows a closer check of its wording and qualifications. The surrounding archive is evidence available for investigation, rather than a collection of additional facts that have all been adopted into workshop guidance or confirmed as relevant to every volunteer.';
// Results whose source details depend on what this context already received.
const passage=(e:Engine,...args:Parameters<Engine['sourcePassage']>):any=>e.sourcePassage(...args);
const locate=(e:Engine,...args:Parameters<Engine['sourceLocate']>):any=>e.sourceLocate(...args);

test('locators paginate duplicates in content UTF-16 coordinates without credit; passages preserve exact originals',()=>{
 const {e,m,s}=setup();try{
  const content='😀 "quote"\\\nALPHA first.\nALPHA second.\nALPHA third.';
  const source=admit(e,s.token,'Complete fictional note',content,m.memoir),w=worker(e,m.memoir);
  const info=e.sourceLocate(w.token,source);assert.equal(info.version,digest(content));assert.equal(info.totalCharacters,content.length);
  const first=e.sourceLocate(w.token,source,'ALPHA',0,1);assert.equal(first.readingCredit,false);
  const at=content.indexOf('ALPHA');
  assert.deepEqual(first.matches,[{offset:at,end:at+5,preceding:content.slice(0,at),following:content.slice(at+5)}]);
  assert.throws(()=>e.sourceLocate(w.token,source,'ALPHA',first.nextOffset!,1),{code:'inspection_changed'});
  const second=e.sourceLocate(w.token,source,'ALPHA',first.nextOffset!,1,first.version);
  const third=e.sourceLocate(w.token,source,'ALPHA',second.nextOffset!,1,first.version);
  assert.equal(third.nextOffset,null);assert.equal(third.matches!.length,1);
  assert.equal(e.store.list('source-passage').length,0);assert.equal(e.store.get(`${w.session}:source:${source}`),undefined);
  const passage:any=e.sourcePassage(w.token,source,info.version,first.matches![0].offset,12);
  assert.equal(passage.text,content.slice(passage.offset,passage.end));assert.equal(passage.partial,true);assert.equal(passage.fullSourceCredit,false);
  assert.equal(passage.description,'Complete fictional note');assert.equal(passage.contentSha256,digest(content));
  assert.equal(e.sourcePassage(w.token,source,info.version,passage.offset,12).receipt,passage.receipt);
  assert.equal(e.sourceLocate(w.token,source,'absent').matches!.length,0);
  for(const action of [()=>e.sourceLocate(w.token,source,''),()=>e.sourceLocate(w.token,source,'x',-1),()=>e.sourceLocate(w.token,source,'x',0,101),()=>e.sourcePassage(w.token,source,'wrong'),()=>e.sourcePassage(w.token,source,info.version,content.length),()=>e.sourcePassage(w.token,source,info.version,0,16001)])assert.throws(action);
  assert.equal(e.store.get(source)!.data.content,content);
 }finally{e.close();}
});

test('locate context is bounded, whole-unit and uncredited; many matches shrink it',()=>{
 const {e,m,s}=setup();try{
  const content=`xxxxx😀${'z'.repeat(79)}the WORD here${'y'.repeat(74)}😀${'y'.repeat(100)}`+' WORD.'.repeat(150);
  const source=admit(e,s.token,'Fictional common words',content,m.memoir),w=worker(e,m.memoir);
  const one=e.sourceLocate(w.token,source,'the WORD',0,1).matches![0];
  // An 80-unit edge would split each emoji, so both sides stop short of it.
  assert.equal(one.preceding,'z'.repeat(79));assert.equal(one.following,' here'+'y'.repeat(74));
  const many=e.sourceLocate(w.token,source,'WORD',0,100);
  assert.equal(many.matches!.length,100);
  for(const match of many.matches!){
   assert.ok(match.preceding.length<=32&&match.following.length<=32);
   assert.equal(match.preceding+'WORD'+match.following,content.slice(match.offset-match.preceding.length,match.end+match.following.length));
  }
  assert.ok(many.matches!.reduce((sum,match)=>sum+match.preceding.length+match.following.length,0)<=6400);
  assert.equal(e.store.list('source-passage').length,0);assert.equal(e.store.get(`${w.session}:source:${source}`),undefined);
 }finally{e.close();}
});
test('successor review needs explicit fresh passage receipts; predecessor and search credit cannot pass',()=>{
 const {e,m,s}=setup();try{
  const content='Fictional dispatch instruction. Weekday deliveries end at 17:30. Saturday applicability is unconfirmed.\n'+'Unrelated archive entry. '.repeat(40000);
  const source=admit(e,s.token,'Complete fictional archive',content,m.memoir);
  const request=sendMemory(e,s.token,'Retain delivery instruction and qualification.').batch;
  const w=worker(e,m.memoir,request);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.batches.read(w.token);
  const metadata=e.sourceLocate(w.token,source),old=e.sourcePassage(w.token,source,metadata.version,0,100);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',`${deliveryNarrative}\n\nWeekday deliveries end at 17:30; Saturday applicability is unconfirmed.[^a]\n\n[^a]: ${source}`),key());
  e.tasks.handoff(w.token,`Draft checked at ${source}, version ${metadata.version}, range 0..100. Reread and review.`,key());
  const n=e.tasks.start(w.task,key(),key());prepare(e,n.token,n.entry);prepare(e,n.token,m.index);e.draftRead(n.token,m.index);e.prepareEdit(n.token,m.index);
  assert.throws(()=>e.review(n.token,'Retain','Checked qualification.',[source],key()),{code:'source_unread'});
  assert.throws(()=>e.review(n.token,'Retain','Checked qualification.',[source],key(),[old.receipt]),(error:any)=>error.code==='source_passage_unread'&&error.message.includes('not a passage receipt delivered in this context')&&!error.message.includes(source));
  e.sourceLocate(n.token,source,'17:30');assert.throws(()=>e.review(n.token,'Retain','Checked qualification.',[source],key()),{code:'source_unread'});
  const read=e.sourcePassage(n.token,source,metadata.version,0,100);
  assert.throws(()=>e.review(n.token,'Retain','Checked qualification.',[],key(),[read.receipt]),(error:any)=>error.code==='source_passage_unread'&&error.message.includes(`Receipt ${read.receipt} is for source ${source}`)&&error.message.includes('Leave out receipts for unselected sources')&&error.message.includes('full title and text'));
  const review=e.review(n.token,'Retain','Checked original wording, weekday scope and uncertainty.',[source],key(),[read.receipt]);
  assert.equal(review.evidencePassages[0].offset,0);assert.equal(review.evidencePassages[0].end,100);assert.equal(e.store.get(`${n.session}:source:${source}`),undefined);
  e.publish(n.token,review.token,key());e.batches.confirm(n.token,{item:e.store.get(request)!.data.items[0].item,result:'saved',pages:[m.index]},key());e.tasks.finish(n.token,'success','Saved weekday rule and Saturday uncertainty.',key());
  const publication=e.store.list('publication',{parent:w.task})[0];
  assert.equal(publication.data.evidencePassages[0].receipt,read.receipt);
  const visible=e.publicationRead(s.token,publication.id);assert.deepEqual(visible.evidencePassages,publication.data.evidencePassages);
  assert.deepEqual(e.exportMemoir(s.token,m.memoir).publications.find(p=>p.id===publication.id)!.data.evidencePassages,publication.data.evidencePassages);
  assert.equal(e.store.get(source)!.data.content,content);assert.equal(e.store.list('incident').length,0);
 }finally{e.close();}
});

test('delivery refusal rolls back receipts and events; cached source never bypasses access',async()=>{
 const {e,m,s}=setup();try{
  const source=admit(e,s.token,'Fictional','Scope and qualification. '.repeat(1000),m.memoir),w=worker(e,m.memoir),info=e.sourceLocate(w.token,source);
  const tools=workerTools(e,w.token,'report',()=>{throw new MemoirError('context_delivery_full','context_delivery_full');}),reader=tools.find(t=>t.name==='source_passage')!;
  const events=e.store.db.prepare('SELECT count(*) AS n FROM events').get()!.n;
  await assert.rejects(reader.execute(key(),{source,version:info.version,offset:0,limit:100}),/context_delivery_full/);
  assert.equal(e.store.list('source-passage').length,0);assert.equal(e.store.db.prepare('SELECT count(*) AS n FROM events').get()!.n,events);
  // The refused delivery did not count as receiving the source details.
  assert.equal(passage(e,w.token,source,info.version,0,100).description,'Fictional');
  const independent=setup();const stranger=worker(e,m.memoir);const privateSource=admit(e,s.token,'Private original','Not ordinary evidence.',m.editor);
  independent.e.close();for(const operation of [(id:string)=>e.sourceLocate(stranger.token,id),(id:string)=>e.sourcePassage(stranger.token,id,info.version)]){
   let a:unknown,b:unknown;try{operation(privateSource);}catch(error){a=String(error);}try{operation('unknown');}catch(error){b=String(error);}assert.equal(a,b);
  }
 }finally{e.close();}
});

test('receipt survives reopening only for original context; full reading remains separate',()=>{
 const f=setup();let e=f.e;try{
  const source=admit(e,f.s.token,'Fictional','Whole little original.',f.m.memoir),w=worker(e,f.m.memoir),info=e.sourceLocate(w.token,source);
  const p=e.sourcePassage(w.token,source,info.version);assert.equal(p.partial,false);assert.equal(p.fullSourceCredit,false);assert.equal(e.store.get(`${w.session}:source:${source}`),undefined);
  e.close();e=new Engine(f.path,undefined,{unit:f.unit});assert.equal(e.sourcePassage(w.token,source,info.version).receipt,p.receipt);
  e.sourceRead(w.token,source);assert.ok(e.store.get(`${w.session}:source:${source}`));
 }finally{e.close();}
});

test('a footnote can reveal a large original identity without delivering it or granting full credit',()=>{
 const {e,m,s}=setup();try{
  const source=admit(e,s.token,'Fictional archive','Scoped instruction. '+'Unrelated entry. '.repeat(50000),m.memoir);
  const writer=worker(e,m.memoir);const evidence=e.sourcePassage(writer.token,source,e.sourceLocate(writer.token,source).version,0,19);prepare(e,writer.token,m.index);e.prepareEdit(writer.token,m.index);e.draft(writer.token,m.index,markdown('Index',`${archiveNarrative}\n\nScoped instruction.[^note]\n\n[^note]: ${source}`),key());
  e.publish(writer.token,e.review(writer.token,'Retain','Fictional claim.',[source],key(),[evidence.receipt]).token,key());
  const reader=worker(e,m.memoir);const page=e.read(reader.token,m.index);assert.equal(page.status,'delivered');
  const located=e.sourceReadReference(reader.token,m.index,'note',page.revision,true);
  assert.equal(located.source.source,source);assert.equal(located.source.content,undefined);assert.equal(located.source.readingCredit,false);
  assert.equal(e.store.get(`${reader.session}:source:${source}`),undefined);
  assert.equal(e.sourcePassage(reader.token,source,located.source.version,0,19).text,'Scoped instruction.');
 }finally{e.close();}
});

test('two deeply escaped oversized originals support staged consultation without full-source credit or alarms',()=>{
 const {e,m,s}=setup();try{
  const originals=[765962,895983].map((size,i)=>{
   const claim=`Archive ${i}: deliveries end at 17:30; weekend applicability is unconfirmed.`;
   const padding=JSON.stringify(JSON.stringify({text:'Unrelated "quoted" record.\n'.repeat(100)}));
   const content=(padding.repeat(Math.ceil(size/padding.length))).slice(0,size)+claim;
   return {content,claim,source:admit(e,s.token,`Complete fictional archive ${i}`,content,m.memoir)};
  });
  const request=sendMemory(e,s.token,'Retain both archive qualifications.').batch;
  const first=worker(e,m.memoir,request);prepare(e,first.token,m.index);e.prepareEdit(first.token,m.index);e.batches.read(first.token);
  const readClaim=(token:string,o:typeof originals[number])=>{
   const located=e.sourceLocate(token,o.source,o.claim),offset=located.matches![0].offset;
   const result=e.sourcePassage(token,o.source,located.version,offset,o.claim.length);
   assert.equal(result.text,o.claim);assert.equal(result.fullSourceCredit,false);return result;
  };
  const initial=readClaim(first.token,originals[0]);
  const body=(count:number)=>deliveryNarrative+'\n\n'+originals.slice(0,count).map((v,j)=>`${v.claim}[^a${j}]\n\n[^a${j}]: ${v.source}`).join('\n\n');
  e.draft(first.token,m.index,markdown('Index',body(1)),key());
  const initialDraft=e.draftRead(first.token,m.index);
  assert.equal(e.store.list('publication',{parent:first.task}).length,0);
  e.tasks.handoff(first.token,'First archive checked and drafted; second archive remains. Reread both relevant passages before the single publication.',key());
  const w={...e.tasks.start(first.task,key(),key()),task:first.task};prepare(e,w.token,w.entry);prepare(e,w.token,m.index);e.batches.read(w.token);e.prepareEdit(w.token,m.index);
  assert.equal(e.draftRead(w.token,m.index).markdown,initialDraft.markdown);
  const second=readClaim(w.token,originals[1]);
  e.draft(w.token,m.index,markdown('Index',body(2)),key());
  const sources=originals.map(o=>o.source);
  assert.throws(()=>e.review(w.token,'Retain archive qualifications','Checked exact original ranges.',sources,key(),[initial.receipt,second.receipt]),{code:'source_passage_unread'});
  assert.throws(()=>e.review(w.token,'Retain archive qualifications','Checked exact original ranges.',sources,key(),[second.receipt]),{code:'source_unread'});
  const reread=readClaim(w.token,originals[0]);
  const review=e.review(w.token,'Retain archive qualifications','Checked both exact original ranges in this context.',sources,key(),[reread.receipt,second.receipt]);
  const published=e.publish(w.token,review.token,key());
  assert.equal(e.store.list('publication',{parent:w.task}).length,1);
  assert.equal(e.store.get(m.index)!.data.body,body(2));
  assert.deepEqual(e.publicationRead(w.token,published.publication).evidencePassages.map((p:{receipt:string})=>p.receipt),[reread.receipt,second.receipt]);
  for(const {item} of e.store.get(request)!.data.items)e.batches.confirm(w.token,{item,result:'saved',pages:[m.index]},key());e.tasks.finish(w.token,'success','Saved both scoped qualifications; did not import unrelated archive entries.',key());
  assert.equal(e.store.list('incident').length,0);
  for(const o of originals){assert.equal(e.store.get(o.source)!.data.content,o.content);assert.equal(e.store.get(`${w.session}:source:${o.source}`),undefined);}
 }finally{e.close();}
});

test('an unstaged inspection limitation can close unable without raising a serious alarm',()=>{
 const {e,m,s}=setup();try{
  const source=admit(e,s.token,'Complete fictional archive','Unrelated archive text. '.repeat(50000),m.memoir);
  const request=sendMemory(e,s.token,'Determine an unstated historical approval.').batch;
  const w=worker(e,m.memoir,request);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.batches.read(w.token);
  for(const {item} of e.store.get(request)!.data.items)e.batches.confirm(w.token,{item,result:'not_saved',reason:'Insufficient evidence; no invented approval.'},key());e.tasks.finish(w.token,'unable','Unable to establish approval; no changes published.',key());
  assert.equal(e.store.get(request)!.state,'replied');assert.equal(e.store.get(w.task)!.data.outcome,'unable');
  assert.equal(e.store.list('incident').length,0);assert.deepEqual(e.store.list('publication',{parent:w.task}),[]);
 }finally{e.close();}
});

// #467: passages report when together they cover the whole original, without
// granting full-source credit; fullSourceCredit reports credit actually held.
test('passages report whole coverage in this context without granting full-source credit',()=>{
 const {e,m,s}=setup();try{
  const content='First half of the record. Second half of the record.';
  const source=admit(e,s.token,'Fictional record',content,m.memoir),w=worker(e,m.memoir),info=e.sourceLocate(w.token,source);
  const half=content.indexOf('Second');
  const second=e.sourcePassage(w.token,source,info.version,half);
  assert.equal(second.passagesCoverSource,false);assert.equal(second.fullSourceCredit,false);
  const first=e.sourcePassage(w.token,source,info.version,0,half+3);
  assert.equal(first.partial,true);assert.equal(first.passagesCoverSource,true);assert.equal(first.fullSourceCredit,false);
  assert.equal(e.store.get(`${w.session}:source:${source}`),undefined);
  const fresh=worker(e,m.memoir);
  assert.equal(e.sourcePassage(fresh.token,source,info.version,0,half).passagesCoverSource,false);
  e.sourceRead(w.token,source);
  assert.equal(e.sourcePassage(w.token,source,info.version,0,4).fullSourceCredit,true);
 }finally{e.close();}
});

// A bundled import's description can outweigh each range read from it.
test('an internal context receives source details with its first passage of a version, then only the marker',()=>{
 const {e,m,s}=setup();try{
  const description='Fictional bundle: '+Array.from({length:40},(_,i)=>`notes/file-${i}.md`).join(', ');
  const content='First original. '.repeat(50)+'Second original. '.repeat(50);
  const source=admit(e,s.token,description,content,m.memoir),w=worker(e,m.memoir),info=locate(e,w.token,source);
  assert.equal(locate(e,w.token,source,'Second').description,description);
  const first=passage(e,w.token,source,info.version,0,100);
  assert.equal(first.description,description);assert.equal(first.contentSha256,info.version);assert.equal(first.sourceDetails,undefined);
  const next=passage(e,w.token,source,info.version,first.nextOffset!,100);
  for(const field of ['description','captured','origin','contentSha256','contentUtf8Bytes','offsetUnits','format'])assert.equal((next as any)[field],undefined,field);
  assert.match(next.sourceDetails!,/delivered earlier in this context/);
  assert.equal(next.text,content.slice(100,200));assert.equal(next.version,info.version);assert.equal(next.totalCharacters,content.length);assert.equal(next.partial,true);
  assert.equal(passage(e,w.token,source,info.version,0,100).description,undefined);
  const located=locate(e,w.token,source,'Second',0,1);assert.equal(located.description,undefined);assert.ok(located.sourceDetails);assert.equal(located.matches!.length,1);
  assert.equal(locate(e,w.token,source).description,description);
  // A fresh context and an outside reader receive the details every time.
  const fresh=worker(e,m.memoir);assert.equal(passage(e,fresh.token,source,info.version,100,100).description,description);
  for(let i=0;i<2;i++){const outside=passage(e,s.token,source,info.version,0,100);assert.equal(outside.description,description);assert.equal(outside.sourceDetails,undefined);assert.equal(outside.format,'source content');}
  assert.equal(locate(e,s.token,source,'Second').description,description);
 }finally{e.close();}
});

test('internal source refusals return the ready next call; outside refusals are unchanged',()=>{
 const {e,m,s}=setup();try{
  const content='ALPHA one. ALPHA two.';
  const source=admit(e,s.token,'Fictional note',content,m.memoir),w=worker(e,m.memoir),info=locate(e,w.token,source);
  const detail=(action:()=>unknown)=>{try{action();}catch(error:any){assert.equal(error.code,'inspection_changed');return error.message;}assert.fail('expected a refusal');};
  const continuation=JSON.parse(detail(()=>locate(e,w.token,source,'ALPHA',3,1)));
  assert.deepEqual(continuation.nextRead,{operation:'source_locate',arguments:{source,quote:'ALPHA',after:3,limit:1,version:info.version}});
  const a=continuation.nextRead.arguments;assert.equal(locate(e,w.token,a.source,a.quote,a.after,a.limit,a.version).matches![0].offset,content.lastIndexOf('ALPHA'));
  const wrong=JSON.parse(detail(()=>passage(e,w.token,source,'wrong',2,5)));
  assert.deepEqual(wrong.nextRead,{operation:'source_passage',arguments:{source,version:info.version,offset:2,limit:5}});
  assert.match(detail(()=>e.sourceReadPart(w.token,source,0,100,info.version)),/At offset 0 omit version.*source_locate content versions do not apply/);
  assert.equal(detail(()=>locate(e,s.token,source,'ALPHA',3,1)),'Pass the source content version when continuing discovery.');
  assert.equal(detail(()=>passage(e,s.token,source,'wrong')),'Locate the source again and use its content version.');
  assert.equal(detail(()=>e.sourceReadPart(s.token,source,0,100,info.version)),'Start at offset 0, then pass the returned version with every subsequent part.');
 }finally{e.close();}
});

test('workers read short source, version and receipt handles; a version selects every passage of it read here (#761)',async()=>{
 const {e,m,s,a}=setup();try{
  const content='Fictional dispatch instruction. Weekday deliveries end at 17:30. Saturday applicability is unconfirmed.\n'+'Unrelated archive entry. '.repeat(400);
  const source=admit(e,s.token,'Fictional archive',content,m.memoir);
  const request=sendMemory(e,s.token,'Retain delivery instruction and qualification.').batch;
  const w=worker(e,m.memoir,request);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.batches.read(w.token);
  const tools=workerTools(e,w.token,'report'),call=async(name:string,args:any)=>{
   const tool=tools.find(t=>t.name===name)!;return JSON.parse(((await tool.execute(key(),tool.prepareArguments!(args) as any)).content[0] as any).text);};
  const located=await call('source_locate',{source,quote:'17:30'});
  assert.match(located.source,/^s-[a-z0-9]{6}$/);assert.match(located.version,/^v-[a-z0-9]{6}$/);
  const first=await call('source_passage',{source:located.source,version:located.version,offset:0,limit:60});
  const second=await call('source_passage',{source:located.source,version:located.version,offset:60,limit:60});
  assert.match(first.receipt,/^p-[a-z0-9]{6}$/);assert.equal(first.source,located.source);assert.equal(second.version,located.version);
  assert.doesNotMatch(JSON.stringify([located,first,second]),/passage_|"s_|"version":"[0-9a-f]/);
  // A refusal's ready next call carries the same handles.
  await assert.rejects(call('source_passage',{source:located.source,version:'v-zzzzzz',offset:0}),(error:any)=>{
   assert.deepEqual(JSON.parse(error.message).nextRead.arguments,{source:located.source,version:located.version,offset:0,limit:8000});return true;});
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',`${deliveryNarrative}\n\nWeekday deliveries end at 17:30; Saturday applicability is unconfirmed.[^a]\n\n[^a]: ${source}`),key());
  // Unread versions are refused; the version selects both receipts, each credited separately.
  await assert.rejects(call('publication_review',{summary:'Retain',explanation:'Checked.',sources:[located.source],evidencePassages:['v-zzzzzz']}),{code:'source_passage_unread'});
  const review=await call('publication_review',{summary:'Retain',explanation:'Checked weekday scope and uncertainty.',sources:[located.source],evidencePassages:[located.version]});
  assert.deepEqual(review.evidencePassages.map((p:any)=>[p.receipt,p.offset,p.end]),[[first.receipt,0,60],[second.receipt,60,120]]);
  const version=(e.sourceLocate(w.token,source) as any).version;
  const mixed=e.review(w.token,'Retain','Checked weekday scope and uncertainty.',[source],key(),[e.store.get(first.receipt)!.parent!,version]);
  assert.equal(mixed.evidencePassages.length,2);
  // Receipts stay context-local: a successor's version selects only its own.
  const n=worker(e,m.memoir);prepare(e,n.token,m.index);e.prepareEdit(n.token,m.index);e.draft(n.token,m.index,markdown('Index',deliveryNarrative+'\n\nWeekday deliveries end at 17:30.'),key());
  assert.throws(()=>e.review(n.token,'Retain','Checked.',[source],key(),[version]),(error:any)=>error.code==='source_passage_unread'&&JSON.parse(error.message).version===version);
  // Outside readers receive receipt handles too, with the same source and version handles.
  const bridge=new MemoryBridge(e,a.token),context=key(),raw=(name:string,args:any)=>bridge.call(name,{memoir:'memoir',...args},context,key()).content[0].text as string;
  for(const page of ['index','external'])raw('read',{memoir:'system',page});
  const outside=(name:string,args:any)=>JSON.parse(raw(name,args));
  const seen=outside('source_passage',{source:located.source,version:located.version,offset:0,limit:60});
  assert.match(seen.receipt,/^p-[a-z0-9]{6}$/);assert.equal(seen.source,located.source);assert.equal(seen.version,located.version);
 }finally{e.close();}
});

test('a refused source passage keeps literal handle text through rollback and refusal presentation',async()=>{
 const {e,m,s}=setup();try{
  const content='s-abc123',source=admit(e,s.token,'Fictional literal',content,m.memoir),w=worker(e,m.memoir);
  e.store.put(row('handle',content,e.store.localScope,{},'',source));
  const info=e.sourceLocate(w.token,source);
  const reader=workerTools(e,w.token,'report',(_name,_key,result)=>{
    throw new MemoirError('delivery_too_large',JSON.stringify({text:JSON.parse(result.content[0].text).text}));
  }).find(t=>t.name==='source_passage')!;
  await assert.rejects(reader.execute(key(),{source,version:info.version}),error=>{
    assert.equal((error as MemoirError).code,'delivery_too_large');
    assert.equal(JSON.parse((error as Error).message).text,content);return true;
  });
  assert.equal(e.store.list('source-passage').length,0);
  assert.equal(e.store.get(source)!.data.content,content);
 }finally{e.close();}
});

test('source content equal to an internal session ID stays exact instead of disappearing',async()=>{
 const {e,m,s}=setup();try{
  const content='ctx_'+'a'.repeat(32),source=admit(e,s.token,'Fictional literal session ID',content,m.memoir),w=worker(e,m.memoir);
  const tools=workerTools(e,w.token,'report'),info=e.sourceLocate(w.token,source);
  for(const [name,args,field] of [
    ['source_read',{source},'content'],
    ['source_passage',{source,version:info.version},'text'],
  ] as const){
    const result=await tools.find(t=>t.name===name)!.execute(key(),args);
    assert.equal(JSON.parse((result.content[0] as any).text)[field],content);
  }
 }finally{e.close();}
});
