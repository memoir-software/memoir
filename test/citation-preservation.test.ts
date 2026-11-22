import {setupUnit as setup} from './native-helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveHandle} from '../src/handles.ts';
import {writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {addedCitations,boundedWarning,citationOccurrences,citationRemovals} from '../src/citation-preservation.ts';
import {citations,proseLength,type Page} from '../src/pages.ts';
import {Engine} from '../src/engine/core.ts';
import {workerTools} from '../src/runner.ts';
import {worker,prepare,markdown,source as admit} from './helpers.ts';
const key=()=>crypto.randomUUID();
const page=(id:string,body:string,links:Page['links']=[]):Page=>({id,body,links,memoir:'m',title:id,name:id,parent:null,requires:[],revision:'r',updated:'now'});

test('a source cited twice that loses one citation warns once, with only the unmatched passages from the page that lost it',()=>{
 const p=page('old','First claim.[^a][^b] Second claim.[^a]\n\nFirst claim.[^a]\n\n[^a]: s_one\n[^b]: s_one\n[^unused]: s_unused');
 assert.equal(citationOccurrences(p).length,4);
 const retained=page('new','First claim.[^renamed]\n\nSecond claim.[^renamed]\n\n[^renamed]: s_one');
 const warnings=citationRemovals([p],[retained],'review');
 assert.equal(warnings.length,1);assert.equal(warnings[0].source,'s_one');assert.equal(warnings[0].before,4);assert.equal(warnings[0].after,2);
 assert.deepEqual(warnings[0].passages,[{page:'old',references:['b'],passage:'First claim.[^a][^b] Second claim.[^a]'},{page:'old',references:['a'],passage:'First claim.[^a]'}],
  'Kept "First claim." and "Second claim." citations are omitted; the duplicate on each sentence remains.');
 const twice=page('old','Packing needs dry boots.[^a]\n\nAccess needs a badge.[^a]\n\n[^a]: s_one');
 const once=citationRemovals([twice],[page('old','Packing needs dry boots.[^a]\n\nAccess needs a badge.\n\n[^a]: s_one')],'r');
 assert.deepEqual(once.map(w=>[w.before,w.after]),[[2,1]]);
 assert.notEqual(once[0].id,citationRemovals([twice],[page('old','Nothing cited.')],'other')[0].id);
});

test('preserved neighbours and paragraph merges are omitted; overlapping lost passages merge (#358)',()=>{
 const claims=['The studio opens at nine.','Visitors sign in at the desk.','Kilns run on Tuesdays.','Glazes dry overnight.','Aprons are provided.'];
 const before=page('studio',claims.map(c=>`${c}[^h]`).join(' ')+'\n\n[^h]: s_handbook');
 const replaced=page('studio',claims.slice(0,4).map(c=>`${c}[^h]`).join(' ')+' Bring your own apron.[^m]\n\n[^h]: s_handbook\n[^m]: s_memo');
 const [warning,...rest]=citationRemovals([before],[replaced],'r');
 assert.equal(rest.length,0);assert.deepEqual([warning.source,warning.before,warning.after],['s_handbook',5,4]);
 assert.equal(warning.passages.length,1,'Four preserved occurrences no longer repeat the paragraph.');assert.deepEqual(warning.passages[0].references,['h']);
 assert.match(warning.passages[0].passage,/Aprons are provided\.\[\^h\]$/);
 assert.deepEqual(addedCitations([before],[replaced]).map(a=>[a.source,a.passages.length]),[['s_memo',1]]);
 const merged=page('studio','- Doors open at nine.[^h]\n- Kilns run on Tuesdays.[^h]\n\nGlazes dry overnight.[^h]\n\nAprons are provided.[^h]\n\n[^h]: s_handbook');
 const joined=page('studio','Doors open at nine.[^k] Kilns run on Tuesdays.[^k] Glazes dry overnight.[^k]\n\n[^k]: s_handbook');
 assert.deepEqual(citationRemovals([merged],[joined],'r').map(w=>[w.before,w.after,w.passages]),[[4,3,[{page:'studio',references:['h'],passage:'Aprons are provided.[^h]'}]]],
  'Joining paragraphs, relabelling and dropping list markers keep the matched sentences.');
 const dense=page('old','Kilns run on Tuesdays.[^h] Kilns cool on Wednesdays.[^h][^k] Glazes dry overnight.[^h]\n\nAprons are provided.[^h]\n\n[^h]: s_handbook\n[^k]: s_handbook');
 const [lost]=citationRemovals([dense],[page('old','Aprons are provided.[^h]\n\n[^h]: s_handbook')],'r');
 assert.deepEqual([lost.before,lost.after,lost.passages],[[5,1,[{page:'old',references:['h','k'],passage:'Kilns run on Tuesdays.[^h] Kilns cool on Wednesdays.[^h][^k] Glazes dry overnight.[^h]'}]]][0],
  'Overlapping excerpts in one paragraph become one passage naming each label once.');
 const twin=page('old','Boots must be dry.[^h]\n\nBoots must be dry.[^h]\n\n[^h]: s_handbook');
 assert.deepEqual(citationRemovals([twin],[page('old','Boots must be dry.[^h]\n\n[^h]: s_handbook')],'r').map(w=>[w.before,w.after,w.passages.length]),[[2,1,1]],
  'A removed duplicate of a kept sentence still warns, with one passage.');
 const reworded=citationRemovals([before],[page('studio','The studio opens at ten.[^h] Visitors sign in at the desk.[^h]\n\n[^h]: s_handbook')],'r')[0];
 assert.deepEqual([reworded.before,reworded.after,reworded.passages.length],[5,2,1]);
 assert.deepEqual(reworded.passages[0].references,['h']);assert.match(reworded.passages[0].passage,/opens at nine.*Aprons are provided/,'Changed and removed neighbours share one excerpt.');
});

test('moves, splits across pages, relabelling and rewording keep every count, so nothing warns or needs evidence (#127)',()=>{
 const before=page('old','## Packing\nBring dry boots[^a]\n\n## Access\nVisitors need a badge.[^b]\n\n- Doors open at nine[^a]\n- Doors close at five[^a]\n\n[^a]: s_one\n[^b]: s_two');
 const split=[page('packing','Dry boots are required.[^x]\n\n- The doors open at nine[^x]\n- Lunch is not provided\n- Doors close at five[^x]\n\n[^x]: s_one'),
  page('access','Every visitor must show a badge → [[badges]].[^z]\n\n[^z]: s_two',[{target:'badges',door:true}])];
 assert.deepEqual(citationRemovals([before],split,'review'),[]);
 assert.deepEqual(citationRemovals(split,[before],'review'),[]);
 assert.deepEqual(addedCitations([before],split),[]);
 const reworded=page('old','Lunch is served in the courtyard.[^a]\n\n[^a]: s_one');
 assert.deepEqual(citationRemovals([page('old','Dry boots are required.[^a]\n\n[^a]: s_one')],[reworded],'r'),[],'Counting ignores sentences, even a changed claim.');
});

test('a split names where reworded citations moved, leaving only the net loss unattributed (#527)',()=>{
 const before=page('guide','Bring waterproof boots to the dunes.[^g]\n\nPack two litres of water per hiker.[^g]\n\nRangers check permits at the gate.[^g]\n\nThe kiosk sells maps on weekends.[^g]\n\n[^g]: s_guide');
 const split=[page('guide','The dune guide is split into packing and access → [[packing]] [[access]].',[{target:'packing',door:true},{target:'access',door:true}]),
  page('packing','Hikers should bring waterproof boots for the dunes.[^p]\n\nEach hiker should pack two litres of water.[^p]\n\n[^p]: s_guide'),
  page('access','At the gate, rangers check every permit.[^a]\n\n[^a]: s_guide')];
 const [warning,...rest]=citationRemovals([before],split,'r');
 assert.equal(rest.length,0);assert.deepEqual([warning.source,warning.before,warning.after],['s_guide',4,3],'Counts span the whole candidate.');
 assert.deepEqual(warning.passages.map(p=>[p.passage,p.movedTo]),[
  ['Bring waterproof boots to the dunes.[^g]','packing'],['Pack two litres of water per hiker.[^g]','packing'],
  ['Rangers check permits at the gate.[^g]','access'],['The kiosk sells maps on weekends.[^g]',undefined]],
  'Each destination receives at most its gain, by the most similar citation; the lost one stays unmarked.');
 assert.deepEqual(addedCitations([before],split),[],'Evidence checks are unchanged.');
 const inPlace=citationRemovals([page('guide','Rangers check permits at the gate.[^g]\n\nThe kiosk sells maps.[^g]\n\n[^g]: s_guide')],[page('guide','At the gate, rangers check permits.[^g]\n\n[^g]: s_guide')],'r')[0];
 assert.ok(inPlace.passages.every(p=>p.movedTo===undefined),'A page with no other gaining page reports no move.');
});

test('a consolidating split excerpts at most five passages, losses first, and locates the rest with an accurate count (#527)',()=>{
 const rooms=['north','south','east'],steps=[0,1,2,3];
 const before=page('guide',rooms.flatMap(r=>steps.map(i=>`The ${r} room step ${i} needs gloves.[^g]`)).join('\n\n')+'\n\n[^g]: s_guide');
 const split=[page('guide','Split by room → [[north]] [[south]] [[east]].',rooms.map(target=>({target,door:true}))),
  ...rooms.map(r=>page(r,`Every ${r} room step needs gloves.[^${r}]\n\n[^${r}]: s_guide`))];
 const [warning]=citationRemovals([before],split,'r'),bounded=boundedWarning(warning);
 assert.deepEqual([warning.before,warning.after,warning.passages.length,warning.passages.filter(p=>p.movedTo).length],[12,3,12,3]);
 assert.equal(bounded.passages.length,5);assert.equal(bounded.passageCount,12);assert.ok(bounded.passages.every(p=>!p.movedTo),'The net loss takes the excerpts.');
 assert.deepEqual(bounded.morePassages!.map(p=>[p.page,p.references,p.movedTo??'']).sort(),[['guide',['g'],''],['guide',['g'],'east'],['guide',['g'],'north'],['guide',['g'],'south']],
  'The other seven passages are located by old page and label, grouped per destination.');
 assert.equal(JSON.stringify(boundedWarning({...warning,passages:warning.passages.slice(0,5)})),JSON.stringify({...warning,passages:warning.passages.slice(0,5)}),'Five or fewer are unchanged.');
 const moved=[{page:'a',references:['x'],passage:'Moved one.',movedTo:'b'},...[1,2,3,4,5,6].map(i=>({page:'a',references:[`l${i}`],passage:`Lost ${i}.`})),{page:'a',references:['y'],passage:'Moved two.',movedTo:'b'}];
 const ranked=boundedWarning({...warning,passages:moved});
 assert.deepEqual(ranked.passages.map(p=>p.passage),['Lost 1.','Lost 2.','Lost 3.','Lost 4.','Lost 5.'],'Unattributed losses take the excerpts first, in order.');
 assert.deepEqual(ranked.morePassages,[{page:'a',references:['x','y'],movedTo:'b'},{page:'a',references:['l6']}]);
});

// Contextual openings satisfy ordinary writing admission without altering the
// cited sentences whose counts and loss diagnostics these fixtures exercise.
const kilnLead='This page organizes safety instructions for a fictional kiln workshop. Each numbered step below records the same glove requirement from the retained manual, while its separate citation makes the scope of that requirement visible at the point of use. A later editor may consolidate repetition, but should compare what readers would lose before treating fewer references as an improvement. The workshop record keeps original testimony available so a reader can distinguish an intentional editorial consolidation from an unnoticed omission. This introduction explains the record rather than supplying another kiln procedure.';
const workshopLead='Workshop instructions distinguish what is known about access from the preparation that must finish before the space is used. Those are separate questions: an unresolved access arrangement should remain uncertain, while a drying requirement describes a condition that still matters to the work. This guide keeps those qualifications visible and retains the testimony behind them for later inspection. Its organization can change as readers need clearer routes, but a shorter account should not silently turn uncertainty into permission or make a required preparation disappear. The statements below preserve that distinction.';
const instructionsLead='These detailed workshop instructions retain the access qualification and drying requirement together so readers can understand their different roles. One concerns uncertainty about entering the space; the other concerns preparation before use. A change in wording or placement should keep both meanings available rather than treating a simpler-looking page as proof that either condition has ceased to matter. The retained original lets a later reader inspect what was actually supplied. References support that investigation, while the prose itself must keep every useful qualification intelligible when the page is read on its own.';

test('a review delivers a bounded warning, keeps the full one stored, and names it unchanged next round (#527)',()=>{
 const f=setup(),{e,m,s}=f;
 try{
  const source=admit(e,s.token,'Fictional kiln manual','Each kiln step needs gloves.',m.memoir);
  const steps=[1,2,3,4,5,6,7,8].map(i=>`Kiln step ${i} needs gloves.[^k]`).join('\n\n');
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',`${kilnLead}\n\n${steps}\n\n[^k]: ${source}`),key());
  e.sourceRead(seed.token,source);const r0=e.review(seed.token,'Seed','Fictional kiln steps.',[source],key());e.publish(seed.token,r0.token,key());e.tasks.finish(seed.token,'success','Seeded.',key());
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.sourceRead(w.token,source);
  const body=`${kilnLead}\n\nEvery kiln step needs gloves.[^k]\n\n[^k]: ${source}`;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body),key());
  const first=e.review(w.token,'Consolidate','One citation covers every step.',[source],key()),[warning]=first.warnings as any[];
  assert.deepEqual([warning.before,warning.after,warning.passages.length,warning.passageCount],[8,1,5,8]);
  assert.deepEqual(warning.morePassages.flatMap((p:any)=>p.references),['k']);assert.match((first as any).warningPassages,/read/);
  assert.equal(e.store.get(first.token)!.data.warnings[0].passages.length,8,'The stored review keeps every excerpt.');
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body.replace('Every','Each')),key());
  const second=e.review(w.token,'Consolidate','Reworded uncited prose.',[source],key()),[again]=second.warnings as any[];
  assert.deepEqual([again.passages,again.unchangedSince,again.morePassages],[[],first.token,undefined]);
  assert.equal((second as any).warningPassages,undefined);
  e.publish(w.token,second.token,key(),second.warnings.map(w=>w.id));
 }finally{e.close();}
});

test('a replaced or added source needs evidence; a removed one warns',()=>{
 const before=page('old','Dry boots are required.[^a]\n\n[^a]: s_one');
 const after=[page('old','Dry boots are required.[^b]\n\n[^b]: s_two'),page('child','Badges too.[^c] Twice.[^c]\n\n[^c]: s_three')];
 assert.deepEqual(citationRemovals([before],after,'r').map(w=>w.source),['s_one']);
 assert.deepEqual(addedCitations([before],after).map(a=>[a.source,a.passages.map(p=>p.page)]),[['s_two',['old']],['s_three',['child']]],'Two new citations in one short paragraph share one passage.');
});

test('warning passages respect newline variants and remain bounded for dense citations',()=>{
 for(const separator of ['\n\n','\r\n\r\n','\n  \n']){
  const before=page('old',`First claim.[^a]${separator}Second claim.[^a]${separator}[^a]: s_one`);
  const [warning]=citationRemovals([before],[],'r');
  assert.deepEqual(warning.passages.map(w=>w.passage),['First claim.[^a]','Second claim.[^a]']);
  assert.ok(warning.passages.every(w=>!w.passageTruncated));
 }
 const before=page('old',Array.from({length:100},(_,i)=>`Instruction ${i} retains the fictional workshop qualification.[^a]`).join(' ')+'\n\n[^a]: s_one');
 const [warning]=citationRemovals([before],[],'r');
 assert.equal(warning.passages.length,1);assert.deepEqual(warning.passages[0].references,['a']);assert.equal(warning.passages[0].passageTruncated,undefined);
 for(let i=0;i<100;i++)assert.ok(warning.passages[0].passage.includes(`Instruction ${i} retains`));
 assert.ok(JSON.stringify(warning).length<10000,'Overlapping excerpts merge instead of repeating the paragraph 100 times.');
 const kept=page('old',before.body.replace('Instruction 50 retains the fictional workshop qualification.[^a]','Instruction 50 was withdrawn.'));
 const [one]=citationRemovals([before],[kept],'r');
 assert.equal(one.passages.length,1);assert.ok(one.passages[0].passageTruncated&&one.passages[0].passage.length<=600&&one.passages[0].passage.includes('Instruction 50 retains'),'A lost citation in a long paragraph keeps a bounded excerpt.');
});

function fixture(){
 const f=setup(),{e,m,s}=f;
 const source=admit(e,s.token,'Fictional workshop instruction','Access is unconfirmed. Drying must finish first.',m.memoir);
 const body=`${workshopLead}\n\nAccess is unconfirmed.[^a]\n\nDrying must finish first.[^a]\n\n[^a]: ${source}`;
 const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',body),key());
 e.sourceRead(seed.token,source);const review=e.review(seed.token,'Seed','Retain the complete fictional instructions.',[source],key());e.publish(seed.token,review.token,key());e.tasks.finish(seed.token,'success','Seeded.',key());
 return {...f,source,body};
}

test('actual worker commit tool requires one exact intentional-removal batch and retains it durably',async()=>{
 const f=fixture(),{e,m,source}=f;
 try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.sourceRead(w.token,source);
  const withoutMarkers=`${workshopLead}\n\nAccess is unconfirmed.\n\nDrying must finish first.`;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',withoutMarkers),key());
  const review=e.review(w.token,'Confirm fixture marker removal','This fixture intentionally removes both markers to exercise confirmation.',[],key());
  assert.deepEqual(review.warnings.map(w=>[w.source,w.before,w.after]),[[source,2,0]]);
  const ids=review.warnings.map(w=>w.id),before=e.store.list('publication').length;
  const tool=workerTools(e,w.token).find(t=>t.name==='publication_commit')!;
  const commit=(arguments_:any,call=key())=>tool.execute(call,arguments_),long=(handles:string[])=>handles.map(h=>resolveHandle(e.store,h));
  for(const intentionalCitationRemovals of [undefined,[],[ids[0],ids[0]],[...ids,'unknown'],['foreign']]){
   await assert.rejects(()=>commit({token:review.token,intentionalCitationRemovals}),(error:any)=>{
    assert.equal(error.code,'citation_removal_confirmation');const detail=JSON.parse(error.message);
    assert.deepEqual(long(detail.unconfirmed),ids.filter(id=>!intentionalCitationRemovals?.includes(id)));
    assert.deepEqual(long(detail.unknown.ids),(intentionalCitationRemovals??[]).filter(id=>!ids.includes(id)));
    assert.deepEqual(long(detail.duplicates.ids),intentionalCitationRemovals?.length===2&&intentionalCitationRemovals[0]===intentionalCitationRemovals[1]?[ids[0]]:[]);
    assert.equal(detail.warnings,undefined);assert.match(detail.message,/review remains usable/);assert.match(detail.message,/array.*exactly once/);
    return true;
   });
   assert.equal(e.store.list('publication').length,before);assert.equal(e.store.get(m.index)!.data.body,f.body);
  }
  await assert.rejects(()=>commit({token:review.token,intentionalCitationRemovals:['x'.repeat(100000)]}),(error:any)=>{
   const detail=JSON.parse(error.message);assert.ok(error.message.length<2000);assert.equal(detail.unknown.ids[0].length,97);return true;
  });
  const call=key(),result=await commit({token:review.token,intentionalCitationRemovals:ids},call);
  assert.deepEqual(await commit({token:review.token,intentionalCitationRemovals:ids},call),result);
  const publication=resolveHandle(e.store,JSON.parse((result.content[0] as any).text).publication) as string;
  assert.equal(e.store.get(m.index)!.data.body,withoutMarkers,'confirmation removes markers without dropping the qualifications');
  assert.equal(e.store.list('publication').length,before+1);
  assert.deepEqual(e.store.get(publication)!.data.intentionalCitationRemovals,ids);
  assert.deepEqual(e.publicationRead(f.s.token,publication).intentionalCitationRemovals,ids);
  assert.deepEqual(e.publicationRead(f.s.token,publication).warnings,review.warnings);
  const output=process.env.MEMOIR_CITATION_EVIDENCE;if(output){mkdirSync(output,{recursive:true});writeFileSync(join(output,'ordinary-tool.json'),JSON.stringify({review,tool:{name:tool.name,description:tool.description,parameters:tool.parameters},result,publication:e.store.get(publication)},null,2));}
 }finally{e.close();}
});

test('old candidate acknowledgments cannot approve a changed draft or a fresh review of the same losses',()=>{
 const {e,m,source}=fixture();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.sourceRead(w.token,source);
  const body=`${workshopLead}\n\nAccess is unconfirmed.\n\nDrying must finish first.[^a]\n\n[^a]: ${source}`;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body),key());
  const first=e.review(w.token,'Remove access citation','Fixture correction.',[source],key()),ids=first.warnings.map(w=>w.id);
  assert.equal(ids.length,1);assert.match(first.warnings[0].passages.map(p=>p.passage).join('\n'),/Access is unconfirmed/);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body+'\n\nAnother explanation.'),key());
  assert.throws(()=>e.publish(w.token,first.token,key(),ids),{code:'stale_review'});
  const second=e.review(w.token,'Correct citation','Updated candidate.',[source],key());
  assert.throws(()=>e.publish(w.token,second.token,key(),ids),{code:'citation_removal_confirmation'});
  e.publish(w.token,second.token,key(),second.warnings.map(w=>w.id));
 }finally{e.close();}
});

test('a repeated review names an identical citation warning instead of repeating its passages (#527)',()=>{
 const {e,m,source}=fixture();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.sourceRead(w.token,source);
  const body=`${workshopLead}\n\nAccess is unconfirmed.\n\nDrying must finish first.[^a]\n\n[^a]: ${source}`;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body),key());
  const first=e.review(w.token,'Remove access citation','Fixture correction.',[source],key());
  assert.equal(first.warnings[0].passages.length,1);assert.equal(first.warningsUnchangedSince,undefined);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body+'\n\nAnother explanation.'),key());
  const second=e.review(w.token,'Correct citation','Same loss, other prose.',[source],key(),[],true);
  assert.equal(second.comparedWithReview,first.token);
  assert.deepEqual(second.warnings.map(w=>[w.source,w.before,w.after,w.passages,w.unchangedSince]),[[source,2,1,[],first.token]]);
  assert.notEqual(second.warnings[0].id,first.warnings[0].id);assert.equal(second.warningsUnchangedSince!.review,first.token);
  assert.equal(e.store.get(second.token)!.data.warnings[0].passages.length,1,'The review retains the full warning.');
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',`${workshopLead}\n\nAccess is unconfirmed.\n\nDrying must finish first.`),key());
  const third=e.review(w.token,'Remove both','A changed warning is shown whole.',[],key());
  assert.deepEqual(third.warnings.map(w=>[w.before,w.after,w.passages.length,w.unchangedSince]),[[2,0,2,undefined]]);
  assert.throws(()=>e.publish(w.token,third.token,key(),second.warnings.map(w=>w.id)),{code:'citation_removal_confirmation'});
  e.publish(w.token,third.token,key(),third.warnings.map(w=>w.id));
 }finally{e.close();}
});

test('publication recomputes citation losses even when retained review warnings are empty',()=>{
 const {e,m,body}=fixture();try{
  const before=e.store.list('publication').length;
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',`${workshopLead}\n\nAccess is unconfirmed.\n\nDrying must finish first.`),key());
  const review=e.review(w.token,'Check retained review','Recompute losses from the candidate rather than trusting stored warnings.',[],key());
  const retained=e.store.get(review.token)!;retained.data.warnings=[];e.store.put(retained);
  assert.throws(()=>e.publish(w.token,review.token,key()),{code:'citation_removal_confirmation'});
  assert.equal(e.store.list('publication').length,before);assert.equal(e.store.get(m.index)!.data.body,body);
 }finally{e.close();}
});

const checks={original:'Checked the supplied fictional instructions.',preservation:'This scripted test deliberately exercises missing citation detection.',connections:'Checked the fixture placement.'};
function approve(e:Engine,review:ReturnType<Engine['review']>){
 const v=e.tasks.start(review.reviewers![0],key(),key());prepare(e,v.token,v.entry);
 const packet=e.reviewStage(v.token);assert.deepEqual(packet.warnings,review.warnings);for(const source of packet.sources??[])e.sourceRead(v.token,source.id);
 function read(version:'old'|'proposed',page:string){let out=e.reviewPage(v.token,version,page);if(out.status==='withheld'){for(const p of out.missing!)read(version,p.id);out=e.reviewPage(v.token,version,page);}assert.ok(['delivered','already_delivered'].includes(out.status));}
 for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);
 e.reviewVerdict(v.token,review.token,true,checks,key());e.tasks.finish(v.token,'success','Scripted independent approval.',key());
}

test('structural split and rename match moved citations, while independent approval alone cannot publish loss',()=>{
 const {e,m,s,source}=fixture();try{
  prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'message',text:'Organize the workshop instructions while retaining their evidence and qualifications.'},key());e.unsent.send(s.token,m.memoir,key());
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!,w=e.tasks.start(task,key(),key());
  prepare(e,w.token,w.entry);for(const p of w.required)prepare(e,w.token,p);
  const work=e.editor.attention(w.token).work!;assert.equal(work.kind,'message');e.editor.read(w.token,work.id);e.editor.consider(w.token,'Investigate the requested organization of the workshop instructions.',key());
  e.sourceRead(w.token,source);
  e.tasks.scratchpad(w.token,'Split the cited instructions in the fictional fixture.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());
  const child=e.draft(w.token,null,markdown('Instructions',`${instructionsLead}\n\nAccess is unconfirmed.[^x]\n\nDrying must finish first.[^x]\n\n[^x]: ${source}`),key()).page;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',`${workshopLead}\n\n[[${child}]] explains them.`),key());
  for(const target of [m.index,child])e.prepareEdit(w.token,target);
  const moved=e.review(w.token,'Split','Move the cited instructions intact.',[source],key());assert.deepEqual(moved.warnings,[]);approve(e,moved);e.publish(w.token,moved.token,key());
  prepare(e,w.token,child);e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index,child],false,key());
  for(const target of [m.index,child])e.prepareEdit(w.token,target);e.renamePage(w.token,child,'Workshop instructions',key());
  const renamed=e.review(w.token,'Rename','Change the title only.',[],key());assert.deepEqual(renamed.warnings,[]);approve(e,renamed);e.publish(w.token,renamed.token,key());
  e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[child],false,key());
  e.prepareEdit(w.token,child);e.draft(w.token,child,markdown('Workshop instructions',`${instructionsLead}\n\nAccess is unconfirmed.\n\nDrying must finish first.[^x]\n\n[^x]: ${source}`),key());
  const missing=e.review(w.token,'Remove access citation','Exercise the same-source warning without removing its qualification.',[],key());assert.equal(missing.warnings.length,1);
  const ids=missing.warnings.map(w=>w.id);
  assert.throws(()=>e.publish(w.token,missing.token,key(),ids),{code:'independent_review_required'});
  approve(e,missing);
  assert.throws(()=>e.publish(w.token,missing.token,key()),{code:'citation_removal_confirmation'});
  e.publish(w.token,missing.token,key(),ids);
 }finally{e.close();}
});

test('bounded publication review supplies citation-removal guidance before the commit choice (#757, #758)',async()=>{
 const {e,m}=fixture();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',`${workshopLead}\n\nAccess is unconfirmed.\n\nDrying must finish first.`),key());
  const tool=workerTools(e,w.token,'report',undefined,{afterTool:{publication_review:['sys_testing']}}).find(t=>t.name==='publication_review')!;
  const response=await tool.execute(key(),{summary:'Fixture removal',explanation:'Exercises bounded citation confirmation.',sources:[],bounded:true});
  const result=JSON.parse((response.content[0] as {text:string}).text);
  assert.equal(result.inspectionRequired,true);assert.equal(result.warnings,undefined);
  assert.deepEqual(result.requiredReads,[{operation:'read',arguments:{page:'sys_testing'}}]);assert.equal(result.deliveredInstructions,undefined);
  assert.equal(e.store.get(resolveHandle(e.store,result.token) as string)!.data.warnings.length,1);
 }finally{e.close();}
});

test('a footnote marker inside inline or fenced code is an example, not a citation (#762)',()=>{
 const body='Kilns run on Tuesdays.[^a] Write `[^label]` after a claim.\n\n```\nA claim.[^b]\n```\n\n[^a]: s_one';
 assert.deepEqual(citationOccurrences(page('p',body)).map(o=>o.reference),['a']);
 assert.deepEqual([...citations(body,true)],[['a','s_one']]);
 assert.equal(proseLength(body),proseLength(body.replace('[^a]','')));
 assert.equal(proseLength('Write `[^x]` here.'),'Write `[^x]` here.'.length);
});
