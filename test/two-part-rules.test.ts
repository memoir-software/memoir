import {ruleDocument} from '../src/editorial-rule-document.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {setupUnit,prepare} from './native-helpers.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import {fixtureScribe} from '../tools/fixture-scribe.ts';
import type {Engine} from '../src/engine/core.ts';
import type {EditorialRules} from '../src/editorial-rule-document.ts';
import {row,fail} from '../src/store.ts';
import {workerTools} from '../src/runner.ts';
const key=()=>crypto.randomUUID();
const lead='The workshop keeps its equipment decisions in context so volunteers can understand both the current procedure and the evidence behind it. Measurements describe the conditions in which they were taken and do not promise the same outcome in every later test. Operating guidance sits beside the reasons for choosing it, while historical observations remain recognizable as earlier evidence. Readers use this account to find the appropriate check before working and to distinguish established practice from a provisional suggestion that still needs investigation.';
const md=(title:string,body='')=>`---\nrequires: []\n---\n# ${title}\n\n${lead}${body?'\n\n'+body:''}`;
const checks={original:'Checked fictional support.',preservation:'Compared policy purpose and scope.',connections:'Checked the reader path.'};
const editorial=(read:ReturnType<Engine['read']>)=>'editorialRules' in read?read.editorialRules:undefined;
function start(e:Engine,task:string){const w=e.tasks.start(task,key(),key());prepare(e,w.token,w.entry);for(const p of w.required)prepare(e,w.token,p);return {...w,task};}
function writer(e:Engine,memoir:string){return start(e,fixtureScribe(e,memoir,{assignment:'Maintain the fictional equipment account.'}).task);}
function publish(e:Engine,w:{token:string},summary='Maintain equipment'){
  const r=e.review(w.token,summary,'Keep the fictional account and policy faithful.',[],key());
  for(const task of r.reviewers??[]){const v=start(e,task),packet=e.reviewStage(v.token);
    const read=(version:'old'|'proposed',page:string)=>{const p=e.reviewPage(v.token,version,page);if(p.status==='withheld'){for(const q of p.missing!)read(version,q.id);e.reviewPage(v.token,version,page);}};
    for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);
    e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Checked the policy.',key());
  }
  return e.publish(w.token,r.token,key());
}
function fixture(now?:()=>string){const f=setupUnit(now),{e,m}=f,w=writer(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const child=e.draft(w.token,null,md('Equipment'),key()).page;
  e.draft(w.token,m.index,md('Index',`[[${child}]] explains the equipment checks and their evidence.`),key());
  for(const p of [m.index,child])e.prepareEdit(w.token,p);publish(e,w);e.tasks.finish(w.token,'success','Created the account.',key());return {...f,child};
}
function policy(f:ReturnType<typeof fixture>,page:string,input:EditorialRules|null){const {e,m}=f;
  const w=start(e,fixtureEditor(e,m.memoir,'Set the fictional editorial policy.').task);prepare(e,w.token,page);e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[page],false,key());e.prepareEdit(w.token,page);e.draft(w.token,page,ruleDocument(input),key(),'editorial-rules');const result=publish(e,w);for(const r of e.store.list<any>('task',{parent:w.task}))e.tasks.inspectResult(w.token,r.id);e.tasks.finish(w.token,'success','Policy set.',key());
}
function editor(f:ReturnType<typeof fixture>,memoir=f.m.memoir){const {e}=f,page=e.memoir(memoir).data.index,trigger=`rule-maintenance:${page}`;
  e.store.put(row('maintenance',trigger,memoir,{reason:'rules',page,fingerprint:key()},'',page,'pending'));
  const w=start(e,e.editor.launch(f.m.memoir,{trigger},key()).task!);e.tasks.scratchpad(w.token,'Preserve equipment evidence and clarify the rules that keep its reader path useful.',key());return w;
}

test('local rules stay local, inherited rules reach editing and editor reads, ordinary reads stay plain',()=>{
  const f=fixture(),{e,m,child}=f;try{
    policy(f,m.index,{thisPage:'Keep the overview in reader order.',everythingBelow:'Keep dates beside measurements.'});
    policy(f,child,{thisPage:'Retain the comparison table.',everythingBelow:'Qualify provisional suggestions.'});
    const w=writer(e,m.memoir);prepare(e,w.token,child);const rules=e.prepareEdit(w.token,child);
    assert.doesNotMatch(JSON.stringify(rules),/Keep the overview/);assert.match(JSON.stringify(rules),/Keep dates beside measurements/);assert.match(JSON.stringify(rules),/Retain the comparison table/);
    const ed=editor(f),read=e.read(ed.token,child);assert.equal(read.status,'delivered');assert.match(JSON.stringify(editorial(read)),/Retain the comparison table/);assert.doesNotMatch(JSON.stringify(editorial(read)),/Keep the overview/);
    assert.equal(e.store.get(`${ed.session}:edit:${child}`),undefined,'Automatic rule reading grants no edit credit.');
    const member=e.createCredential(m.memoir,'Reader'),s=e.contexts.open(member.token,key());prepare(e,s.token,s.entry);prepare(e,s.token,m.index);assert.equal(editorial(e.read(s.token,child)),undefined);
    const graph=new Map(e.store.list<any>('page',{memoir:m.memoir,state:'active'}).map(p=>[p.id,p.data]));
    e.draft(w.token,child,md('Equipment','The comparison remains useful.'),key());assert.deepEqual(e.companions.reviewPages(e.session(w.token),graph),[child]);
    policy(f,child,{thisPage:'',everythingBelow:'Qualify provisional suggestions.'});assert.deepEqual(e.companions.reviewPages(e.session(w.token),graph),[]);
    assert.throws(()=>e.review(w.token,'Clarify','Current policy is needed.',[],key()),{code:'edit_preparation_required'});
  }finally{e.close();}
});

test('a refused worker write supplies rules and preparation atomically, including refusal of oversized delivery',async()=>{
  const f=fixture(),{e,m}=f;try{
    policy(f,m.index,{thisPage:'',everythingBelow:'Keep dates beside measurements.'});
    const w=writer(e,m.memoir);prepare(e,w.token,m.index);
    const tools=workerTools(e,w.token,'report'),draft=tools.find(t=>t.name==='draft_write')!;
    const args={page:'index',markdown:md('Index',`[[equipment]] explains the equipment checks and their evidence.`)};
    const refused=await draft.execute(key(),args);assert.match(JSON.stringify(refused),/edit_preparation_required/);assert.match(JSON.stringify(refused),/Keep dates beside measurements/);
    assert.equal(e.store.list('draft',{actor:w.session,state:'active'}).length,0);assert.ok(e.store.get(`${w.session}:edit:${m.index}`));
    const saved=await draft.execute(key(),args);assert.doesNotMatch(JSON.stringify(saved),/edit_preparation_required/);
    const other=writer(e,m.memoir);prepare(e,other.token,m.index);
    const limited=workerTools(e,other.token,'report',()=>fail('delivery_too_large')).find(t=>t.name==='draft_write')!;
    await assert.rejects(limited.execute(key(),args),{code:'delivery_too_large'});assert.equal(e.store.get(`${other.session}:edit:${m.index}`),undefined);assert.equal(e.store.list('draft',{actor:other.session,state:'active'}).length,0);
  }finally{e.close();}
});

test('combined parent and child review retains separate local and inherited policy projections',()=>{
  const f=fixture(),{e,m,child}=f;try{
    policy(f,m.index,{thisPage:'Keep the overview in reader order.',everythingBelow:'Keep dates beside measurements.'});
    const w=writer(e,m.memoir);prepare(e,w.token,child);
    for(const p of [m.index,child])e.prepareEdit(w.token,p);
    e.draft(w.token,m.index,md('Index',`[[${child}]] explains the equipment checks and their dated evidence.`),key());
    e.draft(w.token,child,md('Equipment','Keep the measurements attached to the conditions of the test.'),key());
    for(const p of [m.index,child])e.prepareEdit(w.token,p);
    const r=e.review(w.token,'Clarify the equipment path','Keep local overview guidance out of child policy.',[],key()),rules=r.companions!;
    const local=rules.affected.find(g=>g.pages.includes(m.index))!.proposed.find(p=>p.page===m.index)!;
    const inherited=rules.affected.find(g=>g.pages.includes(child))!.proposed.find(p=>p.page===m.index)!;
    const text=(ref:typeof local)=>rules.guidance.find(g=>g.page===ref.page&&g.revision===ref.revision&&g.scope===ref.scope)!.text!;
    assert.equal(local.scope,'page');assert.equal(inherited.scope,'subtree');
    assert.match(text(local),/Keep the overview/);assert.doesNotMatch(text(inherited),/Keep the overview/);assert.match(text(inherited),/Keep dates/);
  }finally{e.close();}
});

test('declared exclusions require stamped owner-message evidence without exposing private message bodies',()=>{
  const f=fixture(),{e,m}=f;try{
    prepare(e,f.s.token,m.index);e.unsent.add(f.s.token,m.memoir,{kind:'message',text:'Exclude personal addresses from this equipment memoir. PRIVATE unrelated detail.'},key());e.unsent.send(f.s.token,m.memoir,key());
    const message=e.store.list('message',{memoir:m.memoir}).find(r=>r.data.information.includes('PRIVATE unrelated'))!;
    assert.deepEqual(message.data.ownerAuthority,{memoir:m.memoir,account:f.owner.credential});
    const w=editor(f);e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());e.prepareEdit(w.token,m.index);
    const input={thisPage:'',everythingBelow:'Retain useful equipment knowledge.',exclusions:[{scope:'subtree' as const,text:'Do not admit personal addresses. Reopen if the owner changes this boundary.',message:message.id}]};
    const unstamped='old-message';e.store.put(row('message',unstamped,m.memoir,{...message.data,ownerAuthority:undefined},message.actor));
    assert.throws(()=>e.draft(w.token,m.index,ruleDocument({...input,exclusions:[{...input.exclusions[0],message:unstamped}]}),key(),'editorial-rules'),{code:'companion_owner_evidence'});
    assert.throws(()=>e.draft(w.token,m.index,ruleDocument({...input,exclusions:[{...input.exclusions[0],message:'missing'}]}),key(),'editorial-rules'),{code:'companion_owner_evidence'});
    e.draft(w.token,m.index,ruleDocument(input),key(),'editorial-rules');const result=publish(e,w);for(const kind of ['companion','companion-revision','companion-draft'])for(const record of e.store.list(kind))assert.equal(Object.hasOwn(record.data,'rules'),false,'Native policy stores only the authoritative Markdown.');const publicRule=e.readDocument(f.s.token,m.index,'editorial-rules');
    assert.match(publicRule.markdown!,/owner message:/);assert.match(publicRule.markdown!,/Do not admit personal addresses/);assert.doesNotMatch(JSON.stringify(publicRule),/PRIVATE unrelated/);
    assert.doesNotMatch(JSON.stringify(e.publicationRead(f.s.token,result.publication)),/PRIVATE unrelated/);
  }finally{e.close();}
});

test('private editor rules are automatically delivered only under private authority',()=>{
  const f=fixture(),{e,m,unit}=f;try{
    const w=editor(f,m.editor);e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[unit.editor.root],false,key());e.prepareEdit(w.token,unit.editor.root);
    e.draft(w.token,unit.editor.root,ruleDocument({thisPage:'State current concerns before past outcomes.',everythingBelow:'Keep reasons and reopening conditions.'}),key(),'editorial-rules');publish(e,w);
    const read=e.read(w.token,unit.editor.root);assert.match(JSON.stringify(editorial(read)),/State current concerns/);assert.equal(e.read(w.token,m.index).status,'delivered');
    const normal=writer(e,m.memoir);assert.throws(()=>e.read(normal.token,unit.editor.root),{code:'unavailable'});
    const member=e.createCredential(m.memoir,'Reader'),s=e.contexts.open(member.token,key());prepare(e,s.token,s.entry);assert.throws(()=>e.readDocument(s.token,unit.editor.root,'editorial-rules'),{code:'unavailable'});
  }finally{e.close();}
});


test('published rule pressure is discoverable in owner activity and retains its outstanding trigger time',()=>{
 let time='2026-11-13T00:00:00.000Z';const f=fixture(()=>time),{e,m,child}=f;try{
  // An inherited oversized policy is valid input for maintenance, not a reason
  // to block a writer. Exercise the publication producer, not a seeded alert.
  const install=(suffix:string)=>e.store.put(row('companion',`companion:${m.index}`,m.memoir,{page:m.index,revision:key(),text:ruleDocument({thisPage:'',everythingBelow:'Keep the supported context. '.repeat(320)+suffix})},'',m.index));
  const change=()=>{const w=writer(e,m.memoir);prepare(e,w.token,child);e.prepareEdit(w.token,child);e.draft(w.token,child,md('Equipment','The equipment record remains available for the workshop.'),key());publish(e,w);e.tasks.finish(w.token,'success','Maintained the equipment account.',key());};
  install('First');change();
  const record=e.store.get(`rule-maintenance:${child}`)!;assert.ok(record);assert.equal(record.data.reason,'rules');assert.equal(record.data.triggered,e.now());
  prepare(e,f.s.token,m.index);const activity=e.editor.activity(f.s.token,{section:'maintenance'});
  assert.ok(activity.maintenance.some(w=>w.id===record.id));
  const original=record.data.triggered;time=new Date(Date.parse(original)+1000).toISOString();install('Changed');change();
  assert.equal(e.store.get(record.id)!.data.triggered,original);
 }finally{e.close();}
});

test('common preparation delivers each rule projection once per context and rolls back refused delivery',async()=>{
 const f=fixture(),{e,m,child}=f;try{
  policy(f,m.index,{thisPage:'Keep the overview local.',everythingBelow:'Keep dated measurements.'});
  const w=writer(e,m.memoir);prepare(e,w.token,child);
  const tool=workerTools(e,w.token,'report').find(t=>t.name==='edit_prepare')!;
  const call=async(page:string)=>JSON.parse((await tool.execute(key(),{page})).content.filter(c=>c.type==='text').map(c=>c.text).join(''));
  const first=await call('equipment');assert.match(first.rules,/Keep dated measurements/);assert.doesNotMatch(first.rules,/overview local/);
  const repeated=await call('equipment');assert.equal(repeated.rules,'');
  assert.deepEqual(repeated.old,first.old.map((entry:{ruleText:string})=>({
    ...entry,ruleText:entry.ruleText==='included'?'previously_delivered':entry.ruleText
  })));
  assert.equal(repeated.fingerprint,first.fingerprint);
  const newScope=await call('index');assert.match(newScope.rules,/overview local/,'Inherited-only credit cannot suppress the local scope.');
  policy(f,m.index,{thisPage:'Keep the overview local.',everythingBelow:'Keep dates and qualifications with measurements.'});
  const changed=await call('equipment');assert.match(changed.rules,/qualifications/);assert.notEqual(changed.fingerprint,first.fingerprint);
  const fresh=writer(e,m.memoir);prepare(e,fresh.token,child);
  const refused=workerTools(e,fresh.token,'report',()=>fail('delivery_too_large')).find(t=>t.name==='edit_prepare')!;
  await assert.rejects(refused.execute(key(),{page:'equipment'}),{code:'delivery_too_large'});
  assert.equal(e.store.list('rules-delivery',{actor:fresh.session}).length,0);assert.equal(e.store.get(`${fresh.session}:edit:${child}`),undefined);
  const delivered=await workerTools(e,fresh.token,'report').find(t=>t.name==='edit_prepare')!.execute(key(),{page:'equipment'});assert.match(JSON.stringify(delivered),/qualifications/);
  const explicit=writer(e,m.memoir);prepare(e,explicit.token,m.index);e.readDocument(explicit.token,m.index,'editorial-rules');
  const inspected=e.companions.preparationDelivery(e.session(explicit.token),e.prepareEdit(explicit.token,m.index));assert.equal(inspected.rules,'');
  const ed=editor(f);prepare(e,ed.token,child);const edit=await workerTools(e,ed.token,'editor').find(t=>t.name==='edit_prepare')!.execute(key(),{page:'equipment'});
  assert.equal(JSON.parse(edit.content.filter(c=>c.type==='text').map(c=>c.text).join('')).rules,'','Automatic editor reading and explicit preparation share projection receipts.');
 }finally{e.close();}
});

test('rules use the common Markdown draft workflow, with authority, structure, protection, review and continuity',async()=>{
 const f=fixture(),{e,m}=f;try{
  const w=editor(f);prepare(e,w.token,m.index);e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());e.prepareEdit(w.token,m.index);
  const tools=workerTools(e,w.token,'editor');for(const name of ['companion_write','companion_read','companion_draft_read','companion_revert'])assert.equal(tools.some(t=>t.name===name),false);
  const call=async(name:string,args:any)=>JSON.parse((await tools.find(t=>t.name===name)!.execute(key(),args)).content.filter(c=>c.type==='text').map(c=>c.text).join(''));
  const document='editorial-rules',markdown=ruleDocument({thisPage:'Keep the overview useful. Reopen if reader tasks change.',everythingBelow:'Preserve uncertainty.'});
  await assert.rejects(call('draft_write',{page:'index',document,markdown:'# This page\nUnclosed scope'}),{code:'editorial_rules_structure'});
  assert.equal(e.companions.drafts(e.session(w.token)).length,0);
  const saved=await call('draft_write',{page:'index',document,markdown});assert.ok(saved.revision);assert.ok(markdown.length<500);
  assert.equal((await call('read',{page:'index',document})).draft,true);assert.equal((await call('base_read',{page:'index',document})).present,false);
  const before=await call('draft_read',{page:'index',document,diff:true});assert.equal(before.markdown,markdown);
  await assert.rejects(call('draft_edit',{page:'index',document,edits:[{old:'# Everything below',new:'# Other'}]}),{code:'editorial_rules_structure'});
  assert.equal((await call('draft_read',{page:'index',document})).markdown,markdown,'Refusal preserves the earlier draft.');
  await call('draft_edit',{page:'index',document,edits:[{old:'Preserve uncertainty.',new:'Preserve uncertainty and attribution.'}]});
  assert.equal(e.tasks.draftList(w.token).items[0].editorialRules?.arguments.document,document);
  e.tasks.handoff(w.token,'Continue the retained rule document; inspect it in this fresh context before reviewing.',key());
  const next=start(e,w.task);prepare(e,next.token,m.index);e.prepareEdit(next.token,m.index);
  e.baseRead(next.token,m.index,document);
  assert.throws(()=>e.review(next.token,'Clarify rules','Keep evidence qualified.',[],key()),{code:'companion_draft_unread'});
  const retained=e.draftReadCompared(next.token,m.index,false,document);assert.match(retained.markdown!,/uncertainty and attribution/);
  publish(e,next);const current=e.readDocument(f.s.token,m.index,document);assert.match(current.markdown,/uncertainty and attribution/);
  const another=writer(e,m.memoir);prepare(e,another.token,m.index);e.prepareEdit(another.token,m.index);
  assert.throws(()=>e.draft(another.token,m.index,markdown,key(),document),{code:'companion_policy_authority'});
 }finally{e.close();}
});

test('editor tree metadata shows rule placement and scope in the ordinary and private trees without bodies',()=>{
 const f=fixture(),{e,m,unit,child}=f;try{
  policy(f,m.index,{thisPage:'Only the overview.',everythingBelow:''});policy(f,child,{thisPage:'',everythingBelow:'Child and descendants.'});
  const ed=editor(f),tree=e.editor.explore(ed.token,{page:m.index});
  assert.deepEqual(tree.target.editorialRules.scopes,['this-page']);assert.deepEqual(tree.pages.find(p=>p.page===child)!.editorialRules.scopes,['subtree']);
  assert.equal(tree.readingCredit,false);assert.doesNotMatch(JSON.stringify(tree),/Only the overview|Child and descendants/);
  const privateTree=e.editor.explore(ed.token,{page:unit.editor.root});assert.equal(privateTree.target.memoir,unit.editor.scope);assert.deepEqual(privateTree.target.editorialRules.scopes,[]);
  const member=e.createCredential(m.memoir,'Reader'),s=e.contexts.open(member.token,key());prepare(e,s.token,s.entry);
  assert.throws(()=>e.readDocument(s.token,unit.editor.root,'editorial-rules'),{code:'unavailable'});
 }finally{e.close();}
});


test('rules attached to a newly drafted page use the same branch read and published-base distinction',()=>{
 const f=fixture(),{e}=f;try{
  const w=editor(f);e.reorganizationCheck(w.token,checks,key());const page=e.draft(w.token,null,md('New guidance'),key()).page;e.prepareEdit(w.token,page);
  const markdown=ruleDocument({thisPage:'Explain new guidance clearly.',everythingBelow:''});e.draft(w.token,page,markdown,key(),'editorial-rules');
  assert.equal(e.readDocument(w.token,'new-guidance','editorial-rules').markdown,markdown);
  assert.throws(()=>e.baseRead(w.token,'new-guidance','editorial-rules'),{code:'unavailable'});
 }finally{e.close();}
});
