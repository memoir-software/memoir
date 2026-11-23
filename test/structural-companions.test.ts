import {ruleDocument,emptyRuleDocument} from '../src/editorial-rule-document.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {openUnitEngine} from '../src/unit-engine.ts';
import {setupUnit} from './native-helpers.ts';
import {prepare,markdown as pageMarkdown,fixtureScribe,commissioned} from './helpers.ts';
import type {Engine} from '../src/engine/core.ts';
import {createCommandApi} from '../src/command-api.ts';
import {workerTools} from '../src/runner.ts';
const key=()=>crypto.randomUUID();
// Valid native narratives make these tests reach their policy assertions.
// Each layer introduces its own subject rather than repeating its ancestors.
const background:Record<string,string>={
 Index:'The workshop record is a shared starting point for volunteers preparing equipment sessions. It separates the practical subjects that people follow from the alternative perspectives used to compare those subjects. A reader begins here to understand how the record is arranged, then follows an announced route for the level of detail needed. This orientation does not replace the observations kept deeper in the tree: it explains how those observations fit together and lets a new volunteer choose a useful path without already knowing the workshop vocabulary.',
 Alpha:'The first perspective groups workshop subjects by the practical question a volunteer is trying to answer. Its introductions explain what each subject contributes, while the subject pages carry the observations and any finer distinctions. This grouping is useful when someone arrives with a concrete preparation task and needs to see the relationship between the available accounts. Editorial changes can revise which subjects belong here, but the route should still make sense to a reader arriving from the workshop overview and should explain where the relevant detail can be found.',
 Beta:'The second perspective provides another way to understand the workshop record. It can host subjects whose explanation benefits from being considered together, rather than leaving them under a branch chosen only because of their arrival order. The accounts reached from this area retain their own evidence and qualifications. Readers use this perspective to compare related material and decide which account to open next. When a subject moves here, the introduction must describe the resulting arrangement so that the new path remains understandable without knowledge of its earlier location.',
 Leaf:'This subject connects a workshop question with the observation that helps answer it. The subject-level explanation provides context for interpreting the deeper record, including why that record matters and how a volunteer should use it. It does not duplicate the detailed observation. Readers can stop here when they need the broad meaning, or continue when their task requires the underlying account. Its position in the workshop tree supplies the broader perspective, while this page explains the narrower subject and preserves a clear route to the evidence below.',
 Detail:'The detailed account preserves a workshop observation at the level needed for later comparison. It is reached through a subject that explains why the observation matters, so this page can concentrate on the record itself. A reader uses it when the broad subject is insufficient for the practical question at hand, or when an earlier conclusion needs to be checked against what was actually observed. The distinction between this account and its introduction lets the workshop retain useful detail without forcing every reader of the broader subject to consume the entire record.',
};
function markdown(title:string,body:string){return pageMarkdown(title,(background[title==='Replacement'?'Leaf':title]??background.Detail)+'\n\n'+body);}
const reviewSessions=new Map<string,ReturnType<typeof start>>();

const checks={original:'Checked the fictional original.',preservation:'Compared intended policy, its local exceptions and public meaning across all affected paths.',connections:'Checked ordinary navigation and canonical ancestry.'};
const guidance=(packet:any,ref:any)=>packet.guidance.find((p:any)=>p.page===ref.page&&p.revision===ref.revision&&p.scope===ref.scope)?.text??null;
/** The delivered group of pages governed alike, which includes page. */
const affected=(packet:any,page:string)=>packet.affected.find((g:any)=>g.pages.includes(page));
/** The retained review's complete policy path for page. */
const retainedPath=(e:Engine,review:string,page:string)=>e.store.get(review)!.data.companions.paths.find((p:any)=>p.page===page);
function start(e:Engine,task:string){const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);return {...s,task};}
function fixture(){
  const {e,unit,directory,owner,s}=setupUnit();
  const w=start(e,fixtureScribe(e,unit.memoir,{assignment:'Set up fictional routes.'}).task),root=unit.ordinary.root;
  prepare(e,w.token,root);e.prepareEdit(w.token,root);
  const detail=e.draft(w.token,null,markdown('Detail','The detail preserves the workshop observation.'),key()).page;
  const leaf=e.draft(w.token,null,markdown('Leaf',`This subject has a detailed observation.\n\n[[${detail}]] explains it.`),key()).page;
  const alpha=e.draft(w.token,null,markdown('Alpha',`This area holds workshop subjects.\n\n[[${leaf}]] explains the observation.`),key()).page;
  const beta=e.draft(w.token,null,markdown('Beta','This area holds another workshop perspective.'),key()).page;
  e.draft(w.token,root,markdown('Index',`Workshop knowledge has two useful perspectives.\n\n[[${alpha}]] gives the first.\n[[${beta}]] gives the second.`),key());
  const pages=[root,alpha,beta,leaf,detail];for(const p of pages)e.prepareEdit(w.token,p);
  const r=e.review(w.token,'Create routes','Keep the fictional subject discoverable.',[],key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Created routes.',key());
  return {e,unit,directory,owner,s,root,alpha,beta,leaf,detail,pages};
}
function ready(f:ReturnType<typeof fixture>,token:string){for(const p of f.pages){prepare(f.e,token,p);f.e.prepareEdit(token,p);}}
function policy(f:ReturnType<typeof fixture>,page:string,text:string|null,thisPage=''){
  const {e}=f;const fixtureEdit1=fixtureEditor(e,e.session(f.s.token).memoir,'Set the fictional policy as owner.',[],key());
  const w=start(e,fixtureEdit1.task!);e.tasks.scratchpad(w.token,'Keep the fictional policy aligned with its reader path.',key());e.reorganizationCheck(w.token,checks,key());ready(f,w.token);e.reorganizationProtect(w.token,[page],false,key());e.draft(w.token,page,ruleDocument(text===null?null:{thisPage,everythingBelow:text}),key(),'editorial-rules');ready(f,w.token);
  const r=e.review(w.token,'Set policy','Apply the owner instruction.',[],key());reviewer(e,r);const result=e.publish(w.token,r.token,key());for(const task of r.reviewers??[])e.tasks.inspectResult(w.token,task);e.tasks.finish(w.token,'success','Published policy.',key());return result;
}

function scribeTool(e:Engine,token:string){
  const tools=workerTools(e,token,'report');
  return async (name:string,args:object,call=key())=>{
    const tool=tools.find(t=>t.name===name);
    assert.ok(tool,name);
    const result=await tool.execute(call,await tool.prepareArguments!(args));
    return JSON.parse(result.content.map(c=>c.type==='text'?c.text:'').join(''));
  };
}

test('edit preparation identifies the rule text delivered for each old and proposed scope',async()=>{
  const f=fixture(),{e,unit,root,alpha,leaf}=f;
  try{
    policy(f,root,'','Introduce the workshop here.');
    policy(f,alpha,'Keep the date with the observation.');
    const writer=start(e,fixtureScribe(e,unit.memoir,{assignment:'Check the equipment guidance.'}).task);
    prepare(e,writer.token,leaf);
    const call=scribeTool(e,writer.token);
    const first=await call('edit_prepare',{page:'leaf'});
    for(const path of [first.old,first.proposed]){
      assert.deepEqual(path.map((p:{page:string;ruleText:string})=>[p.page,p.ruleText]),
        [['index','none_applicable'],['alpha','included'],['leaf','absent']]);
    }
    assert.equal(first.rules.split('Keep the date with the observation.').length,2);
    assert.doesNotMatch(first.rules,/Introduce the workshop here/);
    const repeat=await call('edit_prepare',{page:'leaf'});
    assert.equal(repeat.rules,'');
    for(const path of [repeat.old,repeat.proposed]){
      assert.deepEqual(path.map((p:{ruleText:string})=>p.ruleText),['none_applicable','previously_delivered','absent']);
    }
    policy(f,alpha,'Keep the location with the date.');
    const changed=await call('edit_prepare',{page:'leaf'});
    assert.equal(changed.old[1].ruleText,'included');
    assert.notEqual(changed.old[1].revision,first.old[1].revision);
    assert.match(changed.rules,/Keep the location with the date/);
  }finally{e.close();}
});

test('prepared rule observations on descendant pages qualify their shared source for editorial attention',async()=>{
  const f=fixture(),{e,unit,s,root,alpha,beta,leaf,detail}=f;
  try{
    policy(f,alpha,'Put the checks in date order.','Open with the practical question.');
    prepare(e,s.token,root);
    const ids:string[]=[];
    let encounteredRevision='';
    for(const [page,name] of [[leaf,'leaf'],[detail,'detail'],[alpha,'alpha']]){
      e.unsent.add(s.token,unit.memoir,{kind:'report',text:'Fictional feedback about the workshop.'},key());
      const batch=e.unsent.send(s.token,unit.memoir,key()).batches[0].batch;
      const w=start(e,e.tasks.launchBatch(batch,key()).task),call=scribeTool(e,w.token);
      prepare(e,w.token,page);
      e.batches.read(w.token);
      const prepared=await call('edit_prepare',{page:name});
      const ruleRevision=prepared.old.find((entry:{page:string})=>entry.page==='alpha').revision;
      assert.match(prepared.rules,new RegExp('Rules from.*alpha.*'+ruleRevision));
      const observation={page:name,ruleRevision,observation:'Date order hides the practical sequence.',outcome:'Followed the prepared guidance and recorded the difficulty.'};
      if(page===leaf){
        encounteredRevision=ruleRevision;
        prepare(e,w.token,beta);await call('edit_prepare',{page:'beta'});
        await assert.rejects(call('curation_issue',{...observation,page:'beta'}),{code:'unavailable'});
        policy(f,alpha,'Organize by equipment.','Open with the practical question.');
      }else assert.notEqual(ruleRevision,encounteredRevision);
      const operation=key(),result=await call('curation_issue',observation,operation);
      assert.deepEqual(await call('curation_issue',observation,operation),result);
      ids.push(result.issue);
      e.batches.confirm(w.token,{item:e.store.get(batch)!.data.items[0].item,result:'unchanged',reason:'Recorded the concern.'},key());
      e.tasks.finish(w.token,'success','Kept the writing and recorded the difficulty.',key());
      assert.equal(e.editor.candidates(unit.memoir).some(work=>work.kind==='issues'),ids.length===3);
    }
    const editor=start(e,e.editor.launch(unit.memoir,{trigger:'issues:'+alpha},key()).task!);
    const work=e.editor.attention(editor.token).work!;
    assert.equal(work.page,alpha);
    assert.deepEqual(new Set(work.issues),new Set(ids));
    const issue=(id:string)=>JSON.parse(e.batches.issueRead(editor.token,id,0,16000).text);
    const inherited=issue(ids[0]);
    assert.equal(inherited.originalPage,'leaf');
    assert.deepEqual(inherited.rule,{page:'alpha',revision:encounteredRevision,scope:'subtree'});
    assert.equal(inherited.report,undefined);
    assert.equal(inherited.publishedResult.items[0].result,'unchanged');
    const historical=e.readDocument(editor.token,alpha,'editorial-rules',String(e.store.get(encounteredRevision)!.parent));
    assert.match(historical.markdown,/Put the checks in date order/);
    assert.equal(issue(ids[1]).originalPage,'detail');
    assert.equal(issue(ids[2]).rule.scope,'document');
    prepare(e,editor.token,alpha);
    e.editor.consider(editor.token,'The inherited rule has been replaced.',key());
    assert.ok(!e.editor.candidates(unit.memoir).some(work=>work.kind==='issues'));
  }finally{e.close();}
});

test('page, local rule and inherited rule observations together trigger one editor for the rule owner',async()=>{
  const f=fixture(),{e,unit,s,root,alpha,leaf}=f;
  try{
    policy(f,alpha,'Date each equipment check.','Lead with the practical question.');
    prepare(e,s.token,root);
    const observations=[
      {target:alpha,name:'alpha',scope:null,text:'The introduction omits the equipment name.'},
      {target:alpha,name:'alpha',scope:'document',text:'The local opening rule obscures the answer.'},
      {target:leaf,name:'leaf',scope:'subtree',text:'The inherited date rule needs an exception for planned checks.'},
    ];
    const issues:string[]=[];
    for(const observation of observations){
      e.unsent.add(s.token,unit.memoir,{kind:'report',text:observation.text},key());
      const batch=e.unsent.send(s.token,unit.memoir,key()).batches[0].batch;
      const writer=start(e,e.tasks.launchBatch(batch,key()).task);
      e.batches.read(writer.token);
      prepare(e,writer.token,observation.target);
      const call=scribeTool(e,writer.token);
      const prepared=await call('edit_prepare',{page:observation.name});
      const revision=prepared.old.find((entry:{page:string})=>entry.page==='alpha').revision;
      const input={page:observation.name,observation:observation.text,outcome:'Kept the current wording.',
        ...(observation.scope ? {ruleRevision:revision} : {})};
      const operation=key();
      const result=await call('curation_issue',input,operation);
      assert.deepEqual(await call('curation_issue',input,operation),result);
      issues.push(result.issue);
      e.batches.confirm(writer.token,{item:e.store.get(batch)!.data.items[0].item,result:'unchanged',reason:'Recorded the observation.'},key());
      e.tasks.finish(writer.token,'success','Retained the observation for the editor.',key());
      const candidates=e.editor.candidates(unit.memoir).filter(work=>work.kind==='issues');
      assert.deepEqual(candidates.map(work=>work.page),issues.length===3 ? [alpha] : []);
    }
    const editor=start(e,e.editor.launch(unit.memoir,{trigger:'issues:'+alpha},key()).task!);
    const work=e.editor.attention(editor.token).work!;
    assert.equal(work.page,alpha);
    assert.deepEqual(new Set(work.issues),new Set(issues));
    for(const [index,id] of issues.entries()){
      const retained=JSON.parse(e.batches.issueRead(editor.token,id,0,16000).text);
      assert.equal(retained.originalPage,observations[index].name);
      assert.equal(retained.rule?.scope??null,observations[index].scope);
    }
    prepare(e,editor.token,alpha);
    e.editor.consider(editor.token,'Considered the three observations together.',key());
    assert.equal(e.editor.candidates(unit.memoir).filter(work=>work.kind==='issues').length,0);
  }finally{e.close();}
});

test('a scheduled review can record an encountered rule without fabricating a report',async()=>{
  const f=fixture(),{e,unit,leaf,alpha}=f;
  try{
    const seed=start(e,fixtureScribe(e,unit.memoir,{assignment:'Schedule fictional page care.'}).task);
    prepare(e,seed.token,leaf);e.prepareEdit(seed.token,leaf);
    const page=e.page(leaf);
    e.draft(seed.token,leaf,pageMarkdown(page.title,page.body+'\n\n- Check the fictional equipment labels. #remind/2000-01-01'),key());
    const reviewed=e.review(seed.token,'Schedule care','Revisit the fictional labels.',[],key());
    e.publish(seed.token,reviewed.token,key());
    e.tasks.finish(seed.token,'success','Scheduled the review.',key());
    assert.ok(!workerTools(e,seed.token,'report').some(t=>t.name==='curation_issue'));
    policy(f,alpha,'Use past tense for every equipment note.');
    const review=start(e,e.tasks.launchDatedReview(unit.memoir,key()).task!);
    const call=scribeTool(e,review.token);
    prepare(e,review.token,leaf);
    const prepared=await call('edit_prepare',{page:'leaf'});
    const ruleRevision=prepared.old.find((entry:{page:string})=>entry.page==='alpha').revision;
    const observation={page:'leaf',observation:'Past tense makes a planned check look complete.',outcome:'Kept the distinction in the report.'};
    await assert.rejects(call('curation_issue',observation),{code:'no_batch'});
    await assert.rejects(call('curation_issue',{...observation,ruleRevision,items:[1]}),{code:'batch_item'});
    const {issue}=await call('curation_issue',{...observation,ruleRevision});
    e.tasks.finish(review.token,'success','The check still has no recorded outcome.',key());
    const retained=JSON.parse(e.batches.issueRead(f.s.token,issue,0,16000).text);
    assert.equal(retained.task,review.task);
    assert.equal(retained.rule.page,alpha);
    assert.ok(!('report' in retained)&&!('batch' in retained));
    assert.equal(e.store.list('batch').length,0);
    assert.ok(!e.editor.candidates(unit.memoir).some(work=>work.kind==='issues'));
  }finally{e.close();}
});
function structural(f:ReturnType<typeof fixture>,protect=f.pages){const w=commissioned(f.e,f.unit.memoir,f.s.token,protect);ready(f,w.token);return w;}
function reviewer(e:Engine,r:{token:string;reviewers?:string[]},approved=true){
  const task=r.reviewers![0],v=e.store.get(task)?.state==='pending'?start(e,task):reviewSessions.get(task)!;reviewSessions.set(task,v);return assess(e,v,r.token,approved);
}
function assess(e:Engine,v:{token:string;task:string},review:string,approved=true){
  const packet=e.reviewStage(v.token);
  const read=(version:'old'|'proposed',page:string)=>{let p=e.reviewPage(v.token,version,page);if(p.status==='withheld'){for(const x of p.missing!)read(version,x.id);p=e.reviewPage(v.token,version,page);}assert.ok(['delivered','already_delivered'].includes(p.status));};
  for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);
  e.reviewVerdict(v.token,review,approved,checks,key());if(approved)e.tasks.finish(v.token,'success','Compared policy and public meaning.',key());return {v,packet};
}

test('companion-only structural stages deliver the exact policy and changed policy cannot reuse approval',()=>{
  const f=fixture(),{e}=f;try{
    policy(f,f.alpha,'This area uses concise working notes.');const w=structural(f);
    e.draft(w.token,f.alpha,ruleDocument({thisPage:'',everythingBelow:'This area keeps concise working notes, with context for readers.'}),key(),'editorial-rules');
    const r=e.review(w.token,'Clarify policy','Preserve its intent.',[],key());
    assert.equal(r.candidate.length,0);assert.throws(()=>e.publish(w.token,r.token,key()),{code:'independent_review_required'});
    const a=reviewer(e,r);assert.equal(a.packet.companions!.authority.mode,'authorized-policy');
    const path=affected(a.packet.companions,f.detail)!;
    assert.equal(guidance(a.packet.companions,path.old.find((p:any)=>p.page===f.alpha)),'# Everything below\n\nThis area uses concise working notes.');
    assert.match(guidance(a.packet.companions,path.proposed.find((p:any)=>p.page===f.alpha)),/context for readers/);
    e.draft(w.token,f.alpha,ruleDocument({thisPage:'',everythingBelow:'This area keeps concise notes with an explicit explanation for each reader.'}),key(),'editorial-rules');ready(f,w.token);
    assert.throws(()=>e.publish(w.token,r.token,key()),{code:'stale_review'});
    const changed=e.review(w.token,'Clarify policy','Preserve intent with clearer wording.',[],key());assert.notEqual(changed.reviewers![0],r.reviewers![0]);assert.equal(changed.reviewRound,2);assert.throws(()=>e.publish(w.token,changed.token,key()),{code:'independent_review_required'});
    reviewer(e,changed);const pub=e.publish(w.token,changed.token,key());assert.equal(pub.status,'published');
    const history=e.publicationRead(f.s.token,pub.publication);
    const summary=e.publicationRead(f.s.token,pub.publication,true);assert.equal(summary.summaryOnly,true);assert.equal('companions' in summary,false);assert.deepEqual(summary.changes,history.changes);
    assert.equal(history.companions.paths.find((p:any)=>p.page===f.detail).old.at(-2).page,f.leaf);
    assert.match(e.readDocument(f.s.token,f.alpha,'editorial-rules').markdown!,/explicit explanation/);
  }finally{e.close();}
});

test('a subtree move binds gained and lost policy for unchanged descendants and negative review blocks it',()=>{
  const f=fixture(),{e}=f;try{
    policy(f,f.alpha,'Use concise working notes in this area.');policy(f,f.beta,'Use explanatory article prose in this area.');
    const w=structural(f);e.draft(w.token,f.alpha,markdown('Alpha','This area now points readers to the other workshop perspective.'),key());
    e.draft(w.token,f.beta,markdown('Beta',`This area holds the workshop observation.\n\n[[${f.leaf}]] explains it.`),key());
    assert.throws(()=>e.review(w.token,'Move subject','Policy consequences need checking.',[],key()),{code:'edit_preparation_required'});ready(f,w.token);
    const r=e.review(w.token,'Move subject','Policy consequences need checking.',[],key()),v=start(e,r.reviewers![0]);
    const a=assess(e,v,r.token,false),detail=affected(a.packet.companions,f.detail)!;
    assert.ok(detail.old.some((x:any)=>x.page===f.alpha));assert.ok(detail.proposed.some((x:any)=>x.page===f.beta));
    assert.equal(r.candidate.some(p=>p.id===f.detail),false,'Unchanged descendant body needs no manufactured draft.');
    assert.throws(()=>e.publish(w.token,r.token,key()),{code:'independent_review_required'});
    const r2=e.review(w.token,'Move subject','The reviewer can examine the explained local exception.',[],key());assert.equal(r2.reviewers![0],v.task);
    assess(e,v,r2.token,true);const result=e.publish(w.token,r2.token,key());const retained=e.publicationRead(f.s.token,result.publication).companions;
    assert.deepEqual(retained.paths.find((p:any)=>p.page===f.detail).old.filter((p:any)=>p.text!==null).map(({page,revision,scope}:any)=>({page,revision,scope})),detail.old);assert.equal(e.page(f.leaf).parent,f.beta);
    const member=e.createCredential(f.unit.memoir,'Fresh ordinary reader'),reader=e.contexts.open(member.token,key());prepare(e,reader.token,reader.entry);
    const root=e.read(reader.token,f.root);assert.match(root.markdown!,/\[\[beta\]\]/);
    const parent=e.read(reader.token,f.beta);assert.match(parent.markdown!,/\[\[leaf\]\]/);
    assert.equal(e.read(reader.token,f.leaf).status,'delivered');const found=e.read(reader.token,f.detail);assert.match(found.markdown!,/workshop observation/);
    assert.doesNotMatch(JSON.stringify([root,parent,found]),/working notes|explanatory article prose/);
    assert.equal(e.store.list('edit-preparation',{actor:reader.session}).length,0,'Ordinary navigation never needs companion preparation.');
  }finally{e.close();}
});

test('adding and removing inherited policy invalidates writers and approved structural dependencies',()=>{
  const f=fixture(),{e}=f;try{
    const w=structural(f,[f.leaf]);e.draft(w.token,f.leaf,markdown('Leaf',`This subject explains a detailed workshop observation.\n\n[[${f.detail}]] gives the details.`),key());
    const r=e.review(w.token,'Clarify subject','Improve its public introduction.',[],key()),a=reviewer(e,r);
    policy(f,f.alpha,'Preserve the area’s concise working-note exception.');
    assert.throws(()=>e.publish(w.token,r.token,key()),{code:'edit_preparation_required'});ready(f,w.token);
    const r2=e.review(w.token,'Clarify subject','Apply the newly delivered policy.',[],key());assert.equal(r2.reviewers![0],a.v.task);
    const packet=e.reviewStage(a.v.token);assert.ok(packet.dependencyDelta?.companions.affected.some((g:any)=>g.pages.includes(f.leaf)));
    assess(e,a.v,r2.token,true);
    policy(f,f.alpha,null);assert.throws(()=>e.publish(w.token,r2.token,key()),{code:'edit_preparation_required'});
    ready(f,w.token);const r3=e.review(w.token,'Clarify subject','Account for policy removal.',[],key());assert.equal(r3.reviewers?.length,0);assert.ok(r3.finalJudgment);assert.equal(e.store.list('task',{parent:w.task}).length,1);e.publish(w.token,r3.token,key());
  }finally{e.close();}
});

test('split and retirement retain old guidance and remove only the retired current companion',async()=>{
  const f=fixture(),{e}=f;try{
    policy(f,f.leaf,'This subject uses concise first-person notes.');const original=e.readDocument(f.s.token,f.leaf,'editorial-rules'),w=structural(f);
    const replacement=e.draft(w.token,null,markdown('Replacement',`This subject preserves the workshop observation and its detail.\n\n[[${f.detail}]] explains it.`),key()).page;
    e.draft(w.token,f.alpha,markdown('Alpha',`This area holds workshop subjects.\n\n[[${replacement}]] explains the observation.`),key());
    e.prepareEdit(w.token,f.leaf);e.retirePage(w.token,f.leaf,key());e.prepareEdit(w.token,f.leaf);prepare(e,w.token,replacement);e.prepareEdit(w.token,replacement);
    e.draft(w.token,replacement,ruleDocument({thisPage:'',everythingBelow:'This subject uses concise first-person notes.'}),key(),'editorial-rules');
    for(const p of [f.root,f.alpha,f.beta,f.detail,replacement]){prepare(e,w.token,p);e.prepareEdit(w.token,p);}
    const r=e.review(w.token,'Split subject','Preserve its policy at the replacement and retire the old subject.',[],key());reviewer(e,r);
    const pub=e.publish(w.token,r.token,key());assert.equal(e.readDocument(f.s.token,f.leaf,'editorial-rules').markdown,emptyRuleDocument);assert.equal(e.readDocument(f.s.token,f.leaf,'editorial-rules',original.revision!).markdown,original.markdown);
    const path=e.publicationRead(f.s.token,pub.publication).companions.paths.find((p:any)=>p.page===f.leaf);assert.deepEqual(path.proposed,[]);assert.equal(path.old.at(-1).text,original.markdown);
    assert.equal(e.readDocument(f.s.token,replacement,'editorial-rules').markdown,original.markdown);assert.equal(e.store.get(`companion:${f.leaf}`)!.state,'removed');
    const member=e.createCredential(f.unit.memoir,'Ordinary reader'),api=createCommandApi(e),contract=api.contract(),alias='workshop';
    const started=await api.command(member.token,{contract,alias,input:{command:'startup'}});
    const current=await api.command(member.token,{contract,alias,acknowledge:started.requestId,input:{command:'read',context:started.context,arguments:{memoir:alias,document:'editorial-rules',page:'leaf (retired)'}}});
    assert.equal(current.result.isError,undefined);assert.equal(current.result.content[0].text,emptyRuleDocument);
    const earlier=original.revision!;
    const historical=await api.command(member.token,{contract,alias,input:{command:'read',context:started.context,arguments:{memoir:alias,document:'editorial-rules',page:'leaf (retired)',revision:earlier}}});
    assert.equal(historical.result.isError,undefined);assert.equal(historical.result.content[0].text,original.markdown);
    const denied=await api.command(member.token,{contract,alias,input:{command:'read',context:started.context,arguments:{memoir:'workshop-editor-memory',document:'editorial-rules',page:'index'}}});assert.equal(denied.result.isError,true);
  }finally{e.close();}
});

test('index policy review includes descendant local guidance without reading unchanged bodies',()=>{
  const f=fixture(),{e}=f;try{
    policy(f,f.leaf,'This subject has a local first-person exception.');
    const fixtureEdit2=fixtureEditor(e,e.session(f.s.token).memoir,'Revise the memoir-wide editorial purpose.',[],key());
    const w=start(e,fixtureEdit2.task!);e.tasks.scratchpad(w.token,'Keep the revised index policy and descendant exceptions intelligible.',key());e.reorganizationCheck(w.token,checks,key());prepare(e,w.token,f.root);e.reorganizationProtect(w.token,[f.root],false,key());e.prepareEdit(w.token,f.root);
    e.draft(w.token,f.root,ruleDocument({thisPage:'',everythingBelow:'Explain the purpose of each area while keeping explicit local exceptions.'}),key(),'editorial-rules');
    const reviewed=e.review(w.token,'Explain purpose','Preserve existing local exceptions.',[],key());
    const detail=affected(reviewed.companions,f.detail)!;
    assert.equal(guidance(reviewed.companions,detail.proposed.find((p:any)=>p.page===f.leaf)),'# Everything below\n\nThis subject has a local first-person exception.');
    assert.equal(reviewed.companions!.guidance.filter(p=>p.page===f.root&&p.scope==='subtree'&&p.text!==null).length,1,'Inherited root text is delivered once for the whole affected subtree.');
    const session=e.session(w.token);for(const page of [f.alpha,f.beta,f.leaf,f.detail])assert.equal(e.store.db.prepare('SELECT 1 FROM credits WHERE session=? AND page=?').get(session.id,page),undefined);
    assert.throws(()=>e.prepareEdit(w.token,f.detail),{code:'read_before_write'});
    assert.throws(()=>e.draft(w.token,f.detail,markdown('Detail','This direct change needs its own reading.'),key()),{code:'protection_required'});
    reviewer(e,reviewed);e.publish(w.token,reviewed.token,key());
  }finally{e.close();}
});

test('structural companion drafts survive fresh-context handoff and abandon clears only unpublished policy',()=>{
  const f=fixture();let {e}=f;try{
    policy(f,f.alpha,'Use concise notes.');const w=structural(f);e.draft(w.token,f.alpha,ruleDocument({thisPage:'',everythingBelow:'Keep concise notes and explain their purpose.'}),key(),'editorial-rules');
    e.tasks.handoff(w.token,'Continue comparing policy and affected descendants.',key());e.close();e=openUnitEngine(f.directory);f.e=e;
    const next=start(e,w.task);ready(f,next.token);assert.throws(()=>e.review(next.token,'Continue','Check the retained policy.',[],key()),{code:'companion_draft_unread'});
    e.draftReadCompared(next.token,f.alpha,false,'editorial-rules');const r=e.review(next.token,'Continue','Check the retained policy.',[],key());reviewer(e,r,false);
    e.reorganizationAbandon(next.token,'Retain the original policy while its ambiguity is considered.',key());assert.equal(e.companions.drafts(e.session(next.token)).length,0);assert.equal(e.readDocument(f.s.token,f.alpha,'editorial-rules').markdown,ruleDocument({thisPage:'',everythingBelow:'Use concise notes.'}));
  }finally{e.close();}
});

for(const inherited of ['', 'Keep the observation date beside its evidence.'])test(`parent local policy preserves two new children's preparation with ${inherited?'unchanged':'empty'} inherited rules`,()=>{
  const f=fixture(),{e}=f;try{
    if(inherited)policy(f,f.alpha,inherited);
    const w=structural(f);
    const first=e.draft(w.token,null,markdown('First addition','This account preserves the first new observation.'),key()).page;
    const second=e.draft(w.token,null,markdown('Second addition','This account preserves the second new observation.'),key()).page;
    e.draft(w.token,f.alpha,markdown('Alpha',`This perspective includes three subjects.\n\n[[${f.leaf}]] explains the original.\n[[${first}]] explains the first addition.\n[[${second}]] explains the second addition.`),key());
    e.prepareEdit(w.token,f.alpha);
    const prepared=[first,second].map(page=>e.prepareEdit(w.token,page));
    e.draft(w.token,f.alpha,ruleDocument({thisPage:'Explain this perspective before listing its subjects.',everythingBelow:inherited}),key(),'editorial-rules');
    // The actor's next operation is review, without refreshing either child.
    const r=e.review(w.token,'Add two observations','Keep the parent orientation local and preserve inherited guidance.',[],key());
    for(const before of prepared){
      const path=retainedPath(e,r.token,before.page)!;
      assert.equal(path.fingerprint,before.fingerprint);
      const parent=path.proposed.find((p:any)=>p.page===f.alpha)!;
      assert.notEqual(parent.revision,before.proposed.find(p=>p.page===f.alpha)!.revision,'Exact current rule evidence is retained despite reusable preparation.');
      assert.equal(guidance(r.companions,parent),inherited?`# Everything below\n\n${inherited}`:null);
      assert.equal(e.store.get(`${w.session}:edit:${before.page}`)!.data.fingerprint,before.fingerprint,'Review does not manufacture new edit credit.');
    }
    reviewer(e,r);e.publish(w.token,r.token,key());
    const fresh=start(e,fixtureScribe(e,f.unit.memoir,{assignment:'Read the newly published observation in a fresh context.'}).task);
    prepare(e,fresh.token,first);
    assert.throws(()=>e.draft(fresh.token,first,markdown('First addition','A later observation still requires this context to prepare.'),key()),{code:'edit_preparation_required'});
  }finally{e.close();}
});

test('unchanged inherited guidance preserves preparation but a later ancestor revision still stales exact review',()=>{
  const f=fixture(),{e}=f;try{
    policy(f,f.alpha,'Keep observations dated.','Explain the first perspective.');
    const w=structural(f,[f.leaf]);
    e.draft(w.token,f.leaf,markdown('Leaf',`This subject explains the dated observation.\n\n[[${f.detail}]] gives the details.`),key());
    const r=e.review(w.token,'Clarify subject','Retain the dated evidence.',[],key());reviewer(e,r);
    const before=retainedPath(e,r.token,f.leaf)!;
    policy(f,f.alpha,'Keep observations dated.','Explain the first perspective and its intended readers.');
    const graph=new Map(e.store.list<any>('page',{memoir:f.unit.memoir,state:'active'}).map(p=>[p.id,p.data]));
    const current=e.companions.require(e.session(w.token),f.leaf,graph)!;
    assert.equal(current.fingerprint,before.fingerprint);
    assert.notEqual(current.old.find(p=>p.page===f.alpha)!.revision,before.old.find((p:any)=>p.page===f.alpha)!.revision);
    assert.throws(()=>e.publish(w.token,r.token,key()),{code:'stale_review'});
    const renewed=e.review(w.token,'Clarify subject','Review the current exact policy evidence.',[],key());reviewer(e,renewed);e.publish(w.token,renewed.token,key());
  }finally{e.close();}
});

test('target rule revisions and inherited text or exclusion evidence still invalidate preparation',()=>{
  const f=fixture(),{e}=f;try{
    policy(f,f.alpha,'Keep observations dated.','Explain this perspective.');
    const ordinary=start(e,fixtureScribe(e,f.unit.memoir,{assignment:'Clarify the perspective.'}).task);ready(f,ordinary.token);
    policy(f,f.alpha,'Keep observations dated.','Explain this perspective.');
    assert.throws(()=>e.draft(ordinary.token,f.alpha,markdown('Alpha',`This perspective keeps its original subject.\n\n[[${f.leaf}]] explains it.`),key()),{code:'edit_preparation_required'},'The target binds even a new revision with identical local text.');
    prepare(e,f.s.token,f.root);
    const messages=['Keep private addresses out of this area.','Keep private addresses out; this is renewed owner direction.'].map(text=>{
      e.unsent.add(f.s.token,f.unit.memoir,{kind:'message',text},key());e.unsent.send(f.s.token,f.unit.memoir,key());
      return e.store.list('message',{memoir:f.unit.memoir}).find(m=>m.data.information.includes(text))!.id;
    });
    const w=structural(f);e.draft(w.token,f.leaf,markdown('Leaf',`This subject keeps the observation qualified.\n\n[[${f.detail}]] explains it.`),key());
    const exclusion=(message:string)=>({scope:'subtree' as const,text:'Do not admit private addresses.',message});
    for(const rules of [
      {thisPage:'Explain this perspective.',everythingBelow:'Keep observations dated and qualified.'},
      {thisPage:'Explain this perspective.',everythingBelow:'Keep observations dated and qualified.',exclusions:[exclusion(messages[0])]},
      {thisPage:'Explain this perspective.',everythingBelow:'Keep observations dated and qualified.',exclusions:[exclusion(messages[1])]},
      {thisPage:'Explain this perspective.',everythingBelow:'Keep observations dated and qualified.'},
    ]){
      e.draft(w.token,f.alpha,ruleDocument(rules),key(),'editorial-rules');
      assert.throws(()=>e.review(w.token,'Clarify subject','Current inherited rules must be prepared.',[],key()),{code:'edit_preparation_required'});
      ready(f,w.token);
    }
  }finally{e.close();}
});

test('moving an edited page between equally unruled parents still requires new preparation',()=>{
  const f=fixture(),{e}=f;try{
    const w=structural(f),before=e.store.get(`${w.session}:edit:${f.leaf}`)!.data;
    e.draft(w.token,f.leaf,markdown('Leaf',`This subject keeps its detailed account.\n\n[[${f.detail}]] explains it.`),key());
    e.draft(w.token,f.alpha,markdown('Alpha','This perspective now directs readers to the other perspective.'),key());
    e.draft(w.token,f.beta,markdown('Beta',`This perspective now holds the subject.\n\n[[${f.leaf}]] explains it.`),key());
    assert.throws(()=>e.review(w.token,'Move subject','An equally unruled path is still a changed path.',[],key()),{code:'edit_preparation_required'});
    const current=e.prepareEdit(w.token,f.leaf);
    assert.ok([...before.proposed,...current.proposed].every(p=>p.text===null));
    assert.notEqual(current.fingerprint,before.fingerprint);
    const r=e.review(w.token,'Move subject','Prepare the actual new ancestry.',[],key());reviewer(e,r);e.publish(w.token,r.token,key());
    assert.equal(e.page(f.leaf).parent,f.beta);
  }finally{e.close();}
});

test('a This page rule leaves unchanged descendants out of review; an inherited change groups them',()=>{
  // Incident of 2026-11-17: a This page rule on a page above 481 descendants
  // put every descendant's whole path into one stage review (767,708 characters).
  const f=fixture(),{e}=f;try{
    const w=structural(f);
    e.draft(w.token,f.alpha,ruleDocument({thisPage:'Explain this perspective before listing its subjects.',everythingBelow:''}),key(),'editorial-rules');
    const local=e.review(w.token,'Orient the perspective','Add a local orientation rule.',[],key());
    assert.deepEqual(e.store.get(local.token)!.data.companions.paths.map((p:any)=>p.page),[f.alpha],'Descendants inherit nothing new, so they are not reviewed as affected.');
    assert.deepEqual(local.companions!.affected.map(g=>g.pages),[[f.alpha]]);
    assert.equal(local.companions!.affected[0].changed,true);
    reviewer(e,local,false);
    e.draft(w.token,f.alpha,ruleDocument({thisPage:'Explain this perspective before listing its subjects.',everythingBelow:'Keep observations dated.'}),key(),'editorial-rules');ready(f,w.token);
    const inherited=e.review(w.token,'Orient the perspective','Add a local orientation rule and dated observations below.',[],key());
    assert.deepEqual(new Set(e.store.get(inherited.token)!.data.companions.paths.map((p:any)=>p.page)),new Set([f.alpha,f.leaf,f.detail]),'The retained record keeps every affected path.');
    const below=affected(inherited.companions,f.detail);
    assert.deepEqual(below.pages.sort(),[f.leaf,f.detail].sort(),'Descendants governed alike share one delivered entry.');
    assert.deepEqual(below.old,[]);assert.deepEqual(below.proposed.map((p:any)=>[p.page,p.scope]),[[f.alpha,'subtree']]);
    assert.equal(guidance(inherited.companions,below.proposed[0]),'# Everything below\n\nKeep observations dated.');
    assert.ok(!JSON.stringify(inherited.companions).includes('fingerprint'),'Preparation fingerprints stay in the retained record.');
  }finally{e.close();}
});
