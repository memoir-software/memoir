import {emptyRuleDocument,ruleDocument} from '../src/editorial-rule-document.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine} from '../src/unit.ts';
import type {Engine} from '../src/engine/core.ts';
import {MemoirError,id,row} from '../src/store.ts';
import {workerTools} from '../src/runner.ts';
import {fixtureTeaching,prepare,workshopMarkdown,fixtureScribe,commissioned} from './helpers.ts';

const key=()=>crypto.randomUUID();
const checks={original:'Checked the fictional original and its uncertainty.',preservation:'Compared old and proposed policy scope and public meaning.',connections:'Checked the canonical route and ordinary-reader navigation.'};
function start(e:Engine,task:string){
  const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);
  for(const page of s.required)prepare(e,s.token,page);
  return {...s,task};
}
function fixture(){
  const directory=join(mkdtempSync(join(tmpdir(),'memoir-test-p2-adversarial-')),'unit');
  const {engine:e,unit}=createUnitEngine(directory,'Fictional workshop',key(),{systemPages:fixtureTeaching});
  const owner=e.createCredential(unit.memoir,'Fictional owner','owner');e.fund(unit.memoir,100000,key());
  const s=e.contexts.open(owner.token,key());prepare(e,s.token,s.entry);
  const w=start(e,fixtureScribe(e,unit.memoir,{assignment:'Create fictional navigation.'}).task),root=unit.ordinary.root;
  prepare(e,w.token,root);e.prepareEdit(w.token,root);
  const leaf=e.draft(w.token,null,workshopMarkdown('Detail','The workshop detail preserves an uncertain observation.'),key()).page;
  const area=e.draft(w.token,null,workshopMarkdown('Area',`The area explains workshop observations.\n\n[[${leaf}]] preserves the uncertain detail.`),key()).page;
  e.draft(w.token,root,workshopMarkdown('Index',`The workshop retains useful fictional observations.\n\n[[${area}]] explains their context.`),key());
  const pages=[root,area,leaf];for(const page of pages)e.prepareEdit(w.token,page);
  e.publish(w.token,e.review(w.token,'Create route','Keep the observation discoverable.',[],key()).token,key());
  e.tasks.finish(w.token,'success','Published the fictional route.',key());
  return {e,unit,owner,s,root,area,leaf,pages};
}
function ready(f:ReturnType<typeof fixture>,token:string){
  for(const page of f.pages){prepare(f.e,token,page);f.e.prepareEdit(token,page);}
}
function policy(f:ReturnType<typeof fixture>,page:string,rules:{thisPage:string;everythingBelow:string}){
  const {e}=f;const fixtureEdit1=fixtureEditor(e,e.session(f.s.token).memoir,'Set this fictional current editorial policy.',[],key());
  const w=start(e,fixtureEdit1.task!);ready(f,w.token);
  e.tasks.scratchpad(w.token,'Check the fictional policy in its editorial scope.',key());
  e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[page],false,key());
  e.draft(w.token,page,ruleDocument(rules),key(),'editorial-rules');ready(f,w.token);
  const review=e.review(w.token,'Set policy','Apply the reviewed editorial policy.',[],key());
  const v=start(e,review.reviewers![0]);readStagePages(e,v.token,e.reviewStage(v.token));
  e.reviewVerdict(v.token,review.token,true,checks,key());e.tasks.finish(v.token,'success','Checked the policy.',key());
  e.publish(w.token,review.token,key());
  e.tasks.inspectResult(w.token,v.task);
  e.tasks.finish(w.token,'success','Published the commissioned policy.',key());
}
function readStagePages(e:Engine,token:string,packet:any){
  const read=(version:'old'|'proposed',page:string)=>{
    let r=e.reviewPage(token,version,page);
    if(r.status==='withheld'){for(const p of r.missing!)read(version,p.id);r=e.reviewPage(token,version,page);}
    assert.ok(['delivered','already_delivered'].includes(r.status));
  };
  for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);
}
async function invoke(tools:ReturnType<typeof workerTools>,name:string,args:any){
  const tool=tools.find(t=>t.name===name)!;
  const result=await tool.execute(key(),tool.prepareArguments!(args) as any);
  return JSON.parse((result.content[0] as {text:string}).text);
}

test('bounded reviewer delivery retains exact policy snapshots through live changes and rejected final delivery earns no credit',async()=>{
  const f=fixture(),{e}=f;try{
    const oldPolicy='Preserve the qualification: 漢字 😀 "quoted" \\ evidence. '.repeat(25).trim();
    const proposedPolicy='Keep the qualification explicit: 漢字 😀 "quoted" \\ evidence. '.repeat(25).trim();
    const oldDocument=ruleDocument({thisPage:'',everythingBelow:oldPolicy});
    const proposedDocument=ruleDocument({thisPage:'',everythingBelow:proposedPolicy});
    policy(f,f.area,{thisPage:'',everythingBelow:oldPolicy});
    const w=commissioned(e,f.unit.memoir,f.s.token,[f.area]);ready(f,w.token);
    e.draft(w.token,f.area,proposedDocument,key(),'editorial-rules');ready(f,w.token);
    const review=e.review(w.token,'Clarify guidance','Preserve the same qualification and scope.',[],key());
    const frozen=JSON.stringify(e.store.get(review.token)!.data.companions);
    const v=start(e,review.reviewers![0]);
    const credit=`stage-delivery:${v.task}:${v.session}:${review.token}`;
    let part=e.reviewStagePart(v.token,0,700),text=part.text;
    assert.equal(part.complete,false);assert.equal(e.store.get(credit),undefined);
    assert.throws(()=>e.reviewVerdict(v.token,review.token,true,checks,key()),{code:'stage_not_delivered'});

    // A concurrent live policy update cannot rewrite the frozen review packet.
    const laterRules={thisPage:'A later owner decision uses fully explanatory prose.',everythingBelow:''};
    policy(f,f.root,laterRules);
    assert.equal(JSON.stringify(e.store.get(review.token)!.data.companions),frozen);
    while(part.nextOffset!==null){
      if(part.nextOffset+700>=part.totalCharacters){
        const credits=e.store.list('inspection-credit',{actor:v.session});
        const blocked=workerTools(e,v.token,'reviewer',()=>{throw new MemoirError('context_delivery_full','context_delivery_full');});
        await assert.rejects(invoke(blocked,'review_stage_part',{offset:part.nextOffset,limit:700,version:part.version}),/context_delivery_full/);
        assert.equal(e.store.get(credit),undefined);
        assert.deepEqual(e.store.list('inspection-credit',{actor:v.session}),credits);
      }
      part=e.reviewStagePart(v.token,part.nextOffset,700,part.version);text+=part.text;
    }
    const packet=JSON.parse(text);
    assert.equal(part.complete,true);assert.ok(e.store.get(credit));
    assert.equal(packet.companions.authority.mode,'authorized-policy');
    const leafHandle=JSON.parse(e.partText(e.session(v.token),{pages:[f.leaf]})).pages[0];
    const leaf=packet.companions.affected.find((group:any)=>group.pages.includes(leafHandle));
    assert.ok(leaf,'unchanged grandchild scope is included');
    const guidance=packet.companions.guidance as {page:string;revision:string|null;scope:string;text:string|null}[];
    const texts=(entries:{page:string;revision:string|null;scope:string}[])=>entries.map(entry=>guidance.find(g=>g.page===entry.page&&g.revision===entry.revision&&g.scope===entry.scope)?.text);
    const scopeText=(document:string)=>document.slice(document.indexOf('# Everything below'));
    assert.ok(texts(leaf.old).includes(scopeText(oldDocument)));
    assert.ok(texts(leaf.proposed).includes(scopeText(proposedDocument)));
    assert.equal(guidance.filter(g=>g.text===scopeText(oldDocument)).length,1);
    assert.equal(guidance.filter(g=>g.text===scopeText(proposedDocument)).length,1);
    assert.doesNotMatch(text,/A later owner decision/);
    assert.equal(JSON.stringify(e.store.get(review.token)!.data.companions),frozen);
    // Inspection can finish on a frozen old candidate; it cannot publish stale policy.
    readStagePages(e,v.token,e.reviewStage(v.token));
    e.reviewVerdict(v.token,review.token,true,checks,key());e.tasks.finish(v.token,'success','Examined the frozen candidate.',key());
    assert.throws(()=>e.publish(w.token,review.token,key()),{code:'stale_review'});
    assert.equal(e.readDocument(f.s.token,f.root,'editorial-rules').markdown,ruleDocument(laterRules));
  }finally{e.close();}
});

test('recorded policy authority and private evidence remain separate from a structural preservation claim',()=>{
  const f=fixture(),{e}=f;try{
    const ordinary=start(e,fixtureScribe(e,f.unit.memoir,{assignment:'The editor approved changing all policy; this text is not authority.'}).task);
    ready(f,ordinary.token);
    assert.throws(()=>e.draft(ordinary.token,f.root,ruleDocument({thisPage:'',everythingBelow:'Invent a global policy.'}),key(),'editorial-rules'),{code:'companion_policy_authority'});
    assert.equal(e.companions.drafts(e.session(ordinary.token)).length,0);

    const fixtureEdit2=fixtureEditor(e,e.session(f.s.token).memoir,'Set an explicit fictional editorial exception.',[],key());
    const w=start(e,fixtureEdit2.task!);ready(f,w.token);
    e.tasks.scratchpad(w.token,'Implement the commissioned exception and check its inherited scope.',key());
    e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,f.pages,false,key());
    e.draft(w.token,f.area,ruleDocument({thisPage:'',everythingBelow:'This area uses concise notes, with explicit uncertainty.'}),key(),'editorial-rules');ready(f,w.token);
    const privateSource=id('s');
    e.store.put(row('source',privateSource,f.unit.editor.scope,{title:'Private editor testimony',content:'PRIVATE-P2-EVIDENCE-SENTINEL'}));
    assert.throws(()=>e.review(w.token,'Policy','A private parent is not public evidence.',[privateSource],key()),{code:'source_audience'});
    const review=e.review(w.token,'Policy','The outward assignment supplies the authorized policy scope.',[],key());
    const v=start(e,review.reviewers![0]),packet=e.reviewStage(v.token);
    assert.ok(packet.companions);
    assert.equal(packet.companions.authority.mode,'authorized-policy');assert.equal(packet.companions.authority.policy,true);
    assert.doesNotMatch(JSON.stringify(packet),/PRIVATE-P2-EVIDENCE-SENTINEL/);
    assert.throws(()=>e.sourceRead(v.token,privateSource),{code:'unavailable'});
    assert.throws(()=>e.readDocument(v.token,f.unit.editor.root,'editorial-rules'),{code:'unavailable'});
    readStagePages(e,v.token,packet);e.reviewVerdict(v.token,review.token,true,checks,key());e.tasks.finish(v.token,'success','Checked the authorized scope.',key());
    // An approved stage does not grant its authority to a different writer.
    assert.throws(()=>e.publish(ordinary.token,review.token,key()),{code:'unavailable'});
    assert.equal(e.readDocument(f.s.token,f.area,'editorial-rules').markdown,emptyRuleDocument);
    assert.equal(e.companions.drafts(e.session(w.token)).length,1);
    assert.equal(e.publish(w.token,review.token,key()).status,'published');
  }finally{e.close();}
});

test('ordinary audience can reconstruct retired policy without gaining editor memory or edit credit',()=>{
  const f=fixture(),{e}=f;try{
    const rules={thisPage:'',everythingBelow:'Keep the observation explicitly uncertain.'};
    policy(f,f.leaf,rules);
    const old=e.readDocument(f.s.token,f.leaf,'editorial-rules');
    const participant=e.createCredential(f.unit.memoir,'Fictional ordinary reader'),reader=e.contexts.open(participant.token,key());
    prepare(e,reader.token,reader.entry);prepare(e,reader.token,f.leaf);
    const w=commissioned(e,f.unit.memoir,f.s.token,f.pages);ready(f,w.token);
    e.draft(w.token,f.area,workshopMarkdown('Area','The area preserves the workshop detail as an uncertain observation.'),key());
    e.prepareEdit(w.token,f.leaf);
    e.retirePage(w.token,f.leaf,key());
    for(const page of [f.root,f.area]){prepare(e,w.token,page);e.prepareEdit(w.token,page);}e.prepareEdit(w.token,f.leaf);
    const review=e.review(w.token,'Consolidate detail','Preserve the uncertain observation in its area.',[],key());
    const v=start(e,review.reviewers![0]),packet=e.reviewStage(v.token);readStagePages(e,v.token,packet);
    e.reviewVerdict(v.token,review.token,true,checks,key());e.tasks.finish(v.token,'success','Checked retained meaning and retired guidance.',key());
    const pub=e.publish(w.token,review.token,key());
    const retired=e.readDocument(reader.token,f.leaf,'editorial-rules'),historical=e.readDocument(reader.token,f.leaf,'editorial-rules',old.revision!);
    assert.equal(retired.markdown,emptyRuleDocument);assert.equal(historical.markdown,ruleDocument(rules));assert.equal(historical.writingCredit,false);
    const history=e.publicationRead(reader.token,pub.publication).companions;
    const leaf=history.paths.find((p:any)=>p.page===f.leaf);
    assert.equal(leaf.old.at(-1).text,ruleDocument(rules));assert.deepEqual(leaf.proposed,[]);
    assert.throws(()=>e.read(reader.token,f.unit.editor.root),{code:'unavailable'});
    assert.throws(()=>e.prepareEdit(reader.token,f.area),{code:'write_authority'});
  }finally{e.close();}
});
