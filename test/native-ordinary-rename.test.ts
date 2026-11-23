import test from 'node:test';
import assert from 'node:assert/strict';
import {setupUnit,prepare} from './native-helpers.ts';
import {fixtureScribe} from '../tools/fixture-scribe.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {workerTools} from '../src/runner.ts';
import {ruleDocument} from '../src/editorial-rule-document.ts';
import {contentRevision,type Page} from '../src/pages.ts';
import type {Engine} from '../src/engine/core.ts';
const key=()=>crypto.randomUUID();
const narratives={
 Index:'The workshop record helps volunteers prepare shared equipment sessions and understand the decisions behind their practical arrangements. It separates booking guidance from the alternative routes readers use to discover it, so a newcomer can find the relevant subject without knowing the vocabulary used by earlier volunteers. The overview introduces those subjects and explains their relationship, while each subject keeps its detailed observations and evidence. This arrangement lets readers choose the depth their task needs without treating the order in which reports arrived as the organization of the record.',
 Travel:'Travel guidance explains how workshop volunteers arrange journeys for equipment sessions. The useful distinction is between the practical booking decision and the broader question of which session to attend: this page concerns the former, while the workshop overview supplies the surrounding context. Readers use the guidance when a session requires a journey and they need to understand the retained booking advice. The record distinguishes a witnessed recommendation from an established requirement, so later volunteers can apply it with the strength and uncertainty its source actually supports.',
 Other:'The comparison route helps workshop volunteers approach booking guidance from a second practical question. A reader who already understands the workshop can use this route to connect preparation work with the journeys needed for equipment sessions. It introduces the relevant subject rather than copying the detailed booking advice, keeping one home for that advice and its supporting testimony. Changes to a subject name should leave this route usable, while changes to its meaning may require revising the introduction so the reader still knows why to follow it.',
};
const md=(title:string,body:string)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;
function start(e:Engine,memoir:string){const t=fixtureScribe(e,memoir,{assignment:'Repair workshop naming while retaining supported knowledge.'}),w=e.tasks.start(t.task,key(),key());prepare(e,w.token,w.entry);return {...w,task:t.task};}
function ready(e:Engine,token:string,pages:string[]){for(const p of pages){prepare(e,token,p);e.prepareEdit(token,p);}}
function fixture(){
 const f=setupUnit(),{e,m}=f,w=start(e,m.memoir);ready(e,w.token,[m.index]);
 const evidence=e.admitSource(m.memoir,e.session(f.s.token).actor,'Volunteer testimony','I recommend booking workshop journeys early; this is advice rather than a requirement.');
 const travel=e.draft(w.token,null,md('Travel',narratives.Travel+`\n\nA volunteer recommends booking early; this is advice rather than a requirement.[^booking]\n\n[^booking]: ${evidence}`),key()).page;
 const other=e.draft(w.token,null,md('Other',narratives.Other+'\n\n→ [[travel]] explains the retained booking recommendation.'),key()).page;
 e.draft(w.token,m.index,md('Index',narratives.Index+'\n\n[[travel]] explains the booking guidance.\n[[other]] offers another route to that guidance.'),key());
 for(const p of [travel,other])e.prepareEdit(w.token,p);
 e.publish(w.token,e.review(w.token,'Seed workshop','Keep the advice and its qualification in one subject with useful routes.',[evidence],key()).token,key());e.tasks.finish(w.token,'success','Seeded.',key());
 return {...f,travel,other,evidence,pages:[m.index,travel,other]};
}
const checks={original:'Compared the retained volunteer testimony.',preservation:'The advice and its qualification are retained.',connections:'The same pages remain on the same paths.'};
function editor(f:ReturnType<typeof fixture>,pages=f.pages){const {e}=f,t=fixtureEditor(e,f.m.memoir),w=e.tasks.start(t.task,key(),key());prepare(e,w.token,w.entry);for(const p of w.required)prepare(e,w.token,p);ready(e,w.token,pages);e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,pages,false,key());return {...w,task:t.task};}
function approve(e:Engine,r:ReturnType<Engine['review']>){
 const w=e.tasks.start(r.reviewers![0],key(),key());prepare(e,w.token,w.entry);const packet=e.reviewStage(w.token);
 const read=(version:'old'|'proposed',page:string)=>{let result=e.reviewPage(w.token,version,page);if(result.status==='withheld'){for(const p of result.missing!)read(version,p.id);result=e.reviewPage(w.token,version,page);}assert.ok(['delivered','already_delivered'].includes(result.status));};
 for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);
 e.reviewVerdict(w.token,r.token,true,checks,key());e.tasks.finish(w.token,'success','Checked the applicable review scope.',key());return packet;
}
function drafts(e:Engine,token:string){return e.store.list<Page>('draft',{actor:e.draftOwner(e.session(token)),state:'active'});}

test('rename names the short opening on a retained referrer and accepts its staged repair',()=>{
 const f=fixture(),{e,m,travel,other}=f;
 try{
  // A published referrer from before the 500-character writing rule.
  const retained=e.store.get<Page>(other)!;
  retained.data.body=retained.data.body.replace(narratives.Other,'Check the workshop route.');
  retained.data.revision=contentRevision(retained.data);
  e.store.put(retained);
  const w=start(e,m.memoir);ready(e,w.token,f.pages);
  assert.throws(()=>e.renamePage(w.token,travel,'Journeys',key()),(error:any)=>{
   const detail=JSON.parse(error.message);
   return error.code==='narrative'&&detail.issue==='opening_too_short'&&detail.page===other;
  });
  assert.deepEqual(drafts(e,w.token),[]);
  e.draftEdit(w.token,other,retained.data.revision,[{old:'Check the workshop route.',new:narratives.Other}],key());
  const renamed=e.renamePage(w.token,travel,'Journeys',key());
  assert.ok(renamed.updatedLinks.includes(other));
  assert.match(e.draftRead(w.token,other).markdown!,/\[\[journeys\]\]/);
 }finally{e.close();}
});

test('ordinary rename publishes source-backed text and named referrers once with stable identity/history',async()=>{
 const f=fixture(),{e,m,travel,other}=f;try{
  const w=start(e,m.memoir);ready(e,w.token,f.pages);const before=e.store.get<Page>(other)!.data;
  const tools=workerTools(e,w.token,'report');assert.equal(tools.filter(t=>t.name==='page_rename').length,1);assert.ok(!tools.some(t=>['page_retire','reorganization_protect'].includes(t.name)));
  const k=key(),renamed=e.renamePage(w.token,'travel','Journeys',k);assert.deepEqual(e.renamePage(w.token,travel,'Journeys',k),renamed);
  assert.deepEqual(new Set(renamed.updatedLinks),new Set([m.index,other]));assert.equal(e.store.get<Page>(travel)!.data.title,'Travel');
  assert.equal(e.credited(e.session(w.token),e.store.get<Page>(travel)!.data),true,'draft title must not replace published reading credit');
  const r=e.review(w.token,'Name the booking subject','Use Journeys while keeping the advice and its original qualification.',[],key());assert.equal(r.candidate.length,3);assert.equal(r.reviewers,undefined);
  const invoke=async(name:string,input:Record<string,unknown>)=>{
    const tool=tools.find(t=>t.name===name)!;
    const result=await tool.execute(key(),tool.prepareArguments!(input) as any);
    return JSON.parse((result.content[0] as {text:string}).text);
  };
  const stage=await invoke('publication_review',{summary:'Rename',explanation:'Keep the existing advice.',sources:[]});
  const page=stage.candidate.find((p:{page:string})=>p.page==='travel');
  assert.equal(page.openAs,'journeys');
  let part=await invoke('publication_review_part',{token:stage.token,page:page.openAs,limit:200}),text=part.text;
  assert.ok(part.next);
  while(part.next){
    assert.equal(part.next.arguments.page,page.openAs);
    part=await invoke(part.next.operation,part.next.arguments);text+=part.text;
  }
  assert.match(text,/# Journeys/);assert.match(text,/advice rather than a requirement/);
  await invoke('publication_commit',{token:stage.token});assert.equal(e.store.get<Page>(travel)!.data.title,'Journeys');assert.equal(e.store.get<Page>(travel)!.data.parent,m.index);
  assert.match(e.store.get<Page>(travel)!.data.body,/advice rather than a requirement/);assert.match(e.store.get<Page>(other)!.data.body,/\[\[journeys\]\]/);
  assert.equal(e.store.get<Page>(other)!.data.revision,before.revision);assert.equal(e.store.get<Page>(other)!.data.updated,before.updated);
  const histories=e.store.list('revision',{parent:travel}).map(r=>r.data.page.title);assert.ok(histories.includes('Travel'));assert.ok(histories.includes('Journeys'));
  assert.equal(e.store.list('publication',{parent:w.task}).length,1);assert.throws(()=>e.renamePage(w.token,travel,'Trips',key()),{code:'write_authority'});
 }finally{e.close();}
});

test('rename refuses unread or protected referrers atomically, keeping previous drafts',()=>{
 const f=fixture(),{e,m,travel,other}=f;try{
  const w=start(e,m.memoir);ready(e,w.token,[m.index,travel]);
  assert.throws(()=>e.renamePage(w.token,travel,'Journeys',key()),{code:'read_before_write'});assert.equal(drafts(e,w.token).length,0);
  ready(e,w.token,[other]);e.draftEdit(w.token,travel,undefined,[{old:'A volunteer recommends',new:'The volunteer recommends'}],key());const retained=structuredClone(drafts(e,w.token));
  const maintenance=editor(f,[other]);assert.throws(()=>e.renamePage(w.token,travel,'Journeys',key()),{code:'under_maintenance'});assert.deepEqual(drafts(e,w.token),retained);
  e.reorganizationAbandon(maintenance.token,'Release the fictional contention.',key());e.renamePage(w.token,travel,'Journeys',key());
  assert.match(e.draftRead(w.token,travel).markdown!,/The volunteer recommends/);
 }finally{e.close();}
});

test('rename cannot silently reconcile a stale held referrer and concurrent edits invalidate review',()=>{
 const f=fixture(),{e,m,travel,other}=f;try{
  const w=start(e,m.memoir);ready(e,w.token,f.pages);e.draftEdit(w.token,other,undefined,[{old:'comparison route',new:'alternative route'}],key());
  const concurrent=start(e,m.memoir);ready(e,concurrent.token,[other]);e.draftEdit(concurrent.token,other,undefined,[{old:'second practical question',new:'different practical question'}],key());e.publish(concurrent.token,e.review(concurrent.token,'Clarify route','Preserve the guidance while clarifying the route.',[],key()).token,key());
  const retained=structuredClone(drafts(e,w.token));assert.throws(()=>e.renamePage(w.token,travel,'Journeys',key()),{code:'draft_base_changed'});assert.deepEqual(drafts(e,w.token),retained);
  e.revertDraft(w.token,other,key());ready(e,w.token,f.pages);e.renamePage(w.token,travel,'Journeys',key());const r=e.review(w.token,'Rename','Keep the same booking subject.',[],key());
  const next=start(e,m.memoir);ready(e,next.token,[travel]);e.draftEdit(next.token,travel,undefined,[{old:'A volunteer recommends',new:'The volunteer recommends'}],key());e.publish(next.token,e.review(next.token,'Clarify witness','Keep the same testimony.',[],key()).token,key());
  assert.throws(()=>e.publish(w.token,r.token,key()),{code:'stale_review'});assert.equal(e.store.get<Page>(travel)!.data.title,'Travel');
 }finally{e.close();}
});

test('same-task rename drafts survive reopen without passing reading credit to a fresh session',()=>{
 const f=fixture();let e=f.e;try{
  const w=start(e,f.m.memoir);ready(e,w.token,f.pages);e.renamePage(w.token,f.travel,'Journeys',key());e.tasks.handoff(w.token,'Inspect the retained rename and publish once.',key());e.close();e=openUnitEngine(f.directory);
  const next=e.tasks.start(w.task,key(),key());prepare(e,next.token,next.entry);ready(e,next.token,f.pages);
  assert.throws(()=>e.renamePage(next.token,'journeys','Trips',key()),{code:'draft_unread'});
  for(const d of drafts(e,next.token))e.draftRead(next.token,d.parent);
  e.renamePage(next.token,'journeys','Trips',key());const r=e.review(next.token,'Rename','Continue the same report and retain all reference identities.',[],key());e.publish(next.token,r.token,key());
  assert.equal(e.store.get<Page>(f.travel)!.data.title,'Trips');assert.equal(e.store.list('publication',{parent:w.task}).length,1);
 }finally{e.close();}
});

test('reverted mechanical referrers rejoin the ordinary publication, and old-name reuse keeps bound identity',()=>{
 const f=fixture(),{e,m,travel,other}=f;try{
  const w=start(e,m.memoir);ready(e,w.token,f.pages);e.renamePage(w.token,travel,'Journeys',key());e.revertDraft(w.token,other,key());e.revertDraft(w.token,m.index,key());
  const r=e.review(w.token,'Rename','Keep every bound route in the same publication.',[],key());assert.equal(r.candidate.length,3);e.publish(w.token,r.token,key());
  const next=start(e,m.memoir);ready(e,next.token,[m.index]);const replacement=e.draft(next.token,null,md('Travel',narratives.Travel+'\n\nThis separately created page has a distinct identity.'),key()).page;
  const root=e.store.get<Page>(m.index)!.data;e.draft(next.token,m.index,md('Index',root.body+'\n\n[[travel]] names a distinct subject.'),key());e.prepareEdit(next.token,replacement);
  e.publish(next.token,e.review(next.token,'Distinguish subjects','The new page reuses a name without taking earlier reference identities.',[],key()).token,key());
  assert.equal(e.store.get<Page>(other)!.data.links[0].target,travel);assert.notEqual(replacement,travel);assert.match(e.store.get<Page>(other)!.data.body,/\[\[journeys\]\]/);
 }finally{e.close();}
});

test('ordinary rename respects local-rule review and changed policy freshness; structural powers stay editor-only',()=>{
 const f=fixture(),{e,m,travel,other}=f;try{
  const policy=editor(f,[travel]);e.draft(policy.token,travel,ruleDocument({thisPage:'Keep the recommendation distinct from a requirement; reconsider if its source changes.',everythingBelow:''}),key(),'editorial-rules');const pr=e.review(policy.token,'Set guidance','Preserve the distinction in later writing.',[],key());approve(e,pr);e.publish(policy.token,pr.token,key());
  const w=start(e,m.memoir);ready(e,w.token,f.pages);e.renamePage(w.token,travel,'Journeys',key());const r=e.review(w.token,'Rename','Retain the supported advice.',[],key());assert.equal(r.reviewScope,'rules');assert.throws(()=>e.publish(w.token,r.token,key()),{code:'independent_review_required'});approve(e,r);
  const changed=editor(f,[travel]);e.draft(changed.token,travel,ruleDocument({thisPage:'Keep the source qualification visible; reconsider only if new testimony changes it.',everythingBelow:''}),key(),'editorial-rules');const cr=e.review(changed.token,'Clarify guidance','Keep its purpose while clarifying the wording.',[],key());approve(e,cr);e.publish(changed.token,cr.token,key());assert.throws(()=>e.publish(w.token,r.token,key()),{code:'edit_preparation_required'});ready(e,w.token,f.pages);assert.throws(()=>e.publish(w.token,r.token,key()),{code:'stale_review'});
  assert.throws(()=>e.retirePage(w.token,other,key()),{code:'reorganization_required'});assert.throws(()=>e.draft(w.token,travel,ruleDocument({thisPage:'',everythingBelow:''}),key(),'editorial-rules'),{code:'companion_policy_authority'});
  e.revertDraft(w.token,travel,key());e.revertDraft(w.token,m.index,key());e.revertDraft(w.token,other,key());ready(e,w.token,f.pages);
  e.draft(w.token,m.index,md('Index',narratives.Index+'\n\n[[other]] offers a comparison.'),key());e.draft(w.token,other,md('Other',narratives.Other+'\n\n[[travel]] explains booking guidance.'),key());assert.throws(()=>e.review(w.token,'Move','This move requires an editor.',[],key()),{code:'reorganization_required'});
 }finally{e.close();}
});

test('new draft rename keeps unresolved link identity and unchanged-title calls create no drafts',async()=>{
 const f=fixture(),{e,m}=f;try{
  const w=start(e,m.memoir);ready(e,w.token,[m.index]);const before=e.store.get<Page>(m.index)!.data;
  assert.equal(e.renamePage(w.token,m.index,'Index',key()).status,'unchanged');assert.equal(drafts(e,w.token).length,0);assert.deepEqual(e.store.get<Page>(m.index)!.data,before);
  e.draft(w.token,m.index,md('Index',before.body+'\n\n[[new-subject]] explains a new booking perspective.'),key());const page=e.draft(w.token,null,md('New subject',narratives.Other),key()).page;e.prepareEdit(w.token,page);
  const rename=workerTools(e,w.token,'report').find(t=>t.name==='page_rename')!,call=key(),args={page:'new-subject',title:'New perspective'};
  const result=await rename.execute(call,args);assert.deepEqual(await rename.execute(call,args),result);assert.equal(JSON.parse((result.content[0] as {text:string}).text).page,'new-perspective');assert.match(e.draftRead(w.token,'new-perspective').markdown!,/# New perspective/);e.prepareEdit(w.token,page);const r=e.review(w.token,'Create named subject','Keep one identity through the unfinished naming choice.',[],key());e.publish(w.token,r.token,key());assert.equal(e.store.get<Page>(page)!.data.title,'New perspective');assert.ok(e.store.get<Page>(m.index)!.data.links.some(l=>l.target===page));
 }finally{e.close();}
});

test('induced referrer recovery rechecks protection atomically before ordinary review',()=>{
 const f=fixture(),{e,m,travel,other}=f;try{
  const w=start(e,m.memoir);ready(e,w.token,f.pages);e.renamePage(w.token,travel,'Journeys',key());e.revertDraft(w.token,other,key());const retained=structuredClone(drafts(e,w.token));
  const maintenance=editor(f,[other]);assert.throws(()=>e.review(w.token,'Rename','Keep every affected route coherent.',[],key()),{code:'under_maintenance'});assert.deepEqual(drafts(e,w.token),retained);
  e.reorganizationAbandon(maintenance.token,'Release the fictional contention.',key());const r=e.review(w.token,'Rename','Keep every affected route coherent.',[],key());assert.equal(r.candidate.length,3);e.publish(w.token,r.token,key());assert.match(e.store.get<Page>(other)!.data.body,/\[\[journeys\]\]/);
 }finally{e.close();}
});

test('draft_write cannot silently reverse a concurrent published rename',()=>{
 const f=fixture(),{e,m,travel}=f;try{
  const w=start(e,m.memoir);ready(e,w.token,f.pages);e.draftEdit(w.token,travel,undefined,[{old:'A volunteer recommends',new:'The volunteer recommends'}],key());const body=drafts(e,w.token).find(d=>d.parent===travel)!.data.body;
  const concurrent=start(e,m.memoir);ready(e,concurrent.token,f.pages);e.renamePage(concurrent.token,travel,'Journeys',key());e.publish(concurrent.token,e.review(concurrent.token,'Rename','Name the same booking subject.',[],key()).token,key());ready(e,w.token,f.pages);
  assert.throws(()=>e.review(w.token,'Reconsider old draft','Preserve the current title.',[],key()),{code:'draft_base_changed'});
  assert.throws(()=>e.draft(w.token,travel,md('Travel',body),key()),(error:any)=>error.code==='write_authority'&&JSON.parse(error.message).expectedTitle==='Journeys');
  e.draft(w.token,travel,md('Journeys',body),key());e.publish(w.token,e.review(w.token,'Clarify witness','Retain the published title and explicitly reconcile the wording.',[],key()).token,key());assert.equal(e.store.get<Page>(travel)!.data.title,'Journeys');
 }finally{e.close();}
});

test('explicit prose reconciliation preserves a retained rename after a concurrent prose-only edit',()=>{
 const f=fixture(),{e,m,travel}=f;try{
  const w=start(e,m.memoir);ready(e,w.token,f.pages);e.renamePage(w.token,travel,'Journeys',key());
  const concurrent=start(e,m.memoir);ready(e,concurrent.token,[travel]);e.draftEdit(concurrent.token,travel,undefined,[{old:'A volunteer recommends',new:'The volunteer recommends'}],key());e.publish(concurrent.token,e.review(concurrent.token,'Clarify witness','Keep the same advice.',[],key()).token,key());ready(e,w.token,f.pages);
  const current=e.store.get<Page>(travel)!.data;e.draft(w.token,travel,md('Journeys',current.body),key());e.publish(w.token,e.review(w.token,'Rename','Explicitly retain current prose with the chosen subject name.',[],key()).token,key());assert.equal(e.store.get<Page>(travel)!.data.title,'Journeys');assert.match(e.store.get<Page>(travel)!.data.body,/The volunteer recommends/);
 }finally{e.close();}
});
