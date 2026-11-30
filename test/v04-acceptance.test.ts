import {ruleDocument} from '../src/editorial-rule-document.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import {attachFixtureResources} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,renameSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import type {Server} from 'node:http';
import {createAssistantMessageEventStream,type Model,type Api,type AssistantMessage} from '@earendil-works/pi-ai';
import type {StreamFn} from '@earendil-works/pi-agent-core';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {runWorker,prepare,fixtureScribe,markdown} from './helpers.ts';
import {row,id} from '../src/store.ts';
import {contentRevision,type Page} from '../src/pages.ts';
import {storeSnapshot,snapshotPages,validateReviewSnapshots} from '../src/review-snapshots.ts';
import {RemoteWorkerReads} from '../src/remote-worker-client.ts';
import {issueRemoteReadCredential,revokeRemoteReadCredential} from '../src/remote-worker-api.ts';
import {workerTools} from '../src/runner.ts';

const key=()=>crypto.randomUUID();
const text=(r:any)=>r.content.map((c:any)=>c.text??'').join('\n');
const context=(r:any)=>{assert.equal(r.isError,undefined,text(r));const c=/Context ID: (c-[a-z0-9]+)/.exec(text(r));assert.ok(c,text(r));return c[1];};
const json=(r:any)=>{assert.equal(r.isError,undefined,text(r));return JSON.parse(text(r));};
const close=(server:Server)=>new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
async function serve(e:ReturnType<typeof openUnitEngine>){
  const server=createMemoryService(e);server.listen(0,'127.0.0.1');await once(server,'listening');
  return {server,endpoint:`http://127.0.0.1:${(server.address() as any).port}/v1/commands`};
}
const simulation:Model<Api>={id:'v04-fictional-writer',name:'Scripted v0.4 acceptance',api:'openai-responses',provider:'simulation',
  baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
type Action={name:string;arguments:any};
type Step=(previous:any)=>Action;
/** The model replacement chooses one tool at a time from actual delivered results.
 * No provider is contacted, and no test code writes the published knowledge. */
function scripted(steps:Step[],observed:Action[]):StreamFn {
  let step=0,serial=0;
  return (_model,c)=>{
    const last=c.messages.findLast((m:any)=>m.role==='toolResult') as any;
    const previous=last?JSON.parse(last.content[0].text):undefined;
    if(previous?.error)throw new Error(`Scripted actor received ${JSON.stringify(previous)}`);
    const action=steps[step++]?.(previous);assert.ok(action,'The worker must finish before exhausting its script');observed.push(action);
    const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:`v04-${++serial}`,name:action.name,arguments:action.arguments}],
      api:'openai-responses',provider:'simulation',model:simulation.id,
      usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
    const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'toolUse',message});return stream;
  };
}
const call=(name:string,args:any):Step=>()=>({name,arguments:args});
const initial='This memoir preserves useful knowledge learned through work. Its organization will grow as contributions arrive.';
const calibrationOpening=initial+' Calibration observations help workshop staff compare what a particular inspection recorded without treating it as a guarantee about every instrument or future check. The record keeps the observation separate from operating permission and from any explanation of why the instrument looks that way. Readers can consult the original log when they need to verify the wording, and later contributions can qualify or supersede the observation while its earlier context remains available as history. This index introduces that shared record and the evidence used for future calibration checks.';
const calibrationClaim='The fictional calibration log records a blue dial.[^dial]';
const originalSource='The calibration dial is blue.';
const checks={original:'Read the original index and its existing rules.',preservation:'Preserve ordinary knowledge and explicit uncertainty through the policy change.',connections:'Keep the canonical index and its public audience unchanged.'};
function start(e:ReturnType<typeof openUnitEngine>,task:string){const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const page of s.required)prepare(e,s.token,page);return s;}
function preparePolicy(e:ReturnType<typeof openUnitEngine>,s:ReturnType<typeof start>,page:string){
 prepare(e,s.token,page);e.tasks.scratchpad(s.token,'Clarify editorial rules while preserving the public index and its audience.',key());
 e.reorganizationCheck(s.token,checks,key());e.reorganizationProtect(s.token,[page],false,key());e.prepareEdit(s.token,page);
}
function approvePolicy(e:ReturnType<typeof openUnitEngine>,writer:ReturnType<typeof start>,r:ReturnType<ReturnType<typeof openUnitEngine>['review']>){
 assert.equal(r.reviewers?.length,1);assert.throws(()=>e.publish(writer.token,r.token,key()),{code:'independent_review_required'});
 const v=start(e,r.reviewers![0]),packet=e.reviewStage(v.token);
 for(const version of ['old','proposed'] as const)for(const page of packet[version])assert.equal(e.reviewPage(v.token,version,page.id).status,'delivered');
 e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Compared the complete policy-only stage with its public index.',key());
}

test('v0.4 unit survives real HTTP contribution, durable scripted publication and a fresh reader with its sibling absent',async()=>{
  const root=mkdtempSync(join(tmpdir(),'memoir-v04-journey-')),aPath=join(root,'alpha'),bPath=join(root,'beta');
  const a=createUnitEngine(aPath,'Alpha',key()),b=createUnitEngine(bPath,'Beta',key());
  let e=a.engine,bOpen=true;
  attachFixtureResources(e,join(root,'resources.sqlite'));e.setResource('simulation',true);e.configureInternalExecution(a.unit.memoir,'simulation');
  const owner=e.createCredential(a.unit.memoir,'Fictional owner','owner'),member=e.createCredential(a.unit.memoir,'Fictional participant');
  const betaMember=b.engine.createCredential(b.unit.memoir,'Fictional beta participant');
  const sa=await serve(e),sb=await serve(b.engine);
  let aServer=sa.server,bServer=sb.server;
  try{
    assert.deepEqual(e.store.list('memoir').filter(m=>m.id!=='system').map(m=>m.data.kind).sort(),['editor','ordinary']);
    const client=new MemoirClient([{name:'alpha',backend:new HttpCommandBackend(sa.endpoint,member.token)},
      {name:'beta',backend:new HttpCommandBackend(sb.endpoint,betaMember.token)}]);
    const started=await client.call({command:'startup'}),c=context(started);
    assert.doesNotMatch(text(started),/report-guidance|writing-guidance|editor-memory \/ index/);
    const source=await client.call({command:'source',context:c,arguments:{memoir:'alpha',title:'Fictional calibration log',excerpt:originalSource}});json(source);
    json(await client.call({command:'contribute',context:c,arguments:{memoir:'alpha',text:'Remember that the fictional calibration log records a blue dial, for future calibration checks.',sources:[1]}}));
    const sent=json(await client.call({command:'send',context:c,arguments:{memoir:'alpha'}}));
    assert.ok(JSON.stringify(sent).includes('b-'));
    const batch=e.store.list('batch',{memoir:a.unit.memoir,state:'pending'})[0];assert.ok(batch);
    assert.equal(b.engine.store.list('batch').length,0,'destination selection is explicit');
    // No shared-store handle remains available: close B and move its whole unit away.
    await close(bServer);b.engine.close();bOpen=false;renameSync(bPath,join(root,'beta-offline'));
    e.fund(a.unit.memoir,100000,key());
    const task=e.tasks.launchBatch(batch.id,key());
    let sourceHandle='',reviewToken='';const observed:Action[]=[];
    const steps:Step[]=[
      call('read',{page:'index'}),call('batch_read',{}),
      previous=>{const body=JSON.parse(previous.text);assert.ok(previous.complete);sourceHandle=body.sources.find((s:any)=>s.title==='Fictional calibration log').source;return {name:'source_read',arguments:{source:sourceHandle}};},
      previous=>{assert.equal(previous.content,originalSource);return {name:'edit_prepare',arguments:{page:'index'}};},
      ()=>({name:'draft_write',arguments:{page:'index',markdown:markdown('Index',`${calibrationOpening}\n\n${calibrationClaim}\n\n[^dial]: ${sourceHandle} Fictional calibration log.`)}}),
      call('read',{page:'system:publish'}),
      ()=>({name:'publication_review',arguments:{summary:'Retain the calibration observation',explanation:'Keep the supplied fictional log observation and its source.',sources:[sourceHandle]}}),
      previous=>{reviewToken=previous.token;assert.ok(reviewToken);return {name:'publication_commit',arguments:{token:reviewToken}};},
      call('item_confirm',{item:1,result:'saved',pages:['index']}),
      call('task_finish',{outcome:'success',completion:'Saved the supplied fictional observation. This scripted mechanical fixture makes no claim about semantic model quality.'})
    ];
    const result=await runWorker(e,task.task,{model:simulation,thinkingLevel:'medium',stream:scripted(steps,observed),maxCalls:30,contextCeiling:100000,charge:()=>1});
    assert.equal(result.state,'finished',JSON.stringify(e.store.list('incident')));
    assert.equal(e.store.list('publication',{memoir:a.unit.memoir}).length,1);
    assert.equal(e.store.get(batch.id)!.state,'replied');
    assert.equal(observed.filter(a=>a.name==='publication_commit').length,1);
    assert.equal(observed.filter(a=>a.name==='task_finish').length,1);
    const publication=e.store.list('publication',{memoir:a.unit.memoir})[0],original=batch.data.sources[0];
    assert.deepEqual(publication.data.sources,[original]);assert.equal(e.store.get(original)!.data.content,originalSource);
    assert.equal(e.page(a.unit.ordinary.root).body,`${calibrationOpening}\n\n${calibrationClaim}\n\n[^dial]: ${original} Fictional calibration log.`);
    const retained=JSON.stringify({publication,batch:e.store.get(batch.id)});
    assert.equal(e.store.get(b.unit.memoir),undefined);
    assert.equal(e.store.get(b.unit.ordinary.root),undefined);
    // Reopen only A: local serving cannot rely on an already-open sibling handle.
    await close(aServer);e.close();e=openUnitEngine(aPath);
    const freshService=await serve(e);aServer=freshService.server;
    const fresh=new MemoirClient([{name:'alpha',backend:new HttpCommandBackend(freshService.endpoint,member.token)}]);
    const freshContext=context(await fresh.call({command:'startup',arguments:{indexes:false}}));assert.notEqual(freshContext,c);
    const recalled=await fresh.call({command:'read',context:freshContext,arguments:{memoir:'alpha',page:'index'}});
    assert.equal(text(recalled),`# alpha / index\n\n${calibrationOpening}\n\n${calibrationClaim}\n`);
    const evidence=json(await fresh.call({command:'source_reference',context:freshContext,arguments:{memoir:'alpha',page:'index',reference:'dial'}}));
    assert.equal(evidence.source.content,originalSource);
    const replied=json(await fresh.call({command:'wait',context:freshContext,arguments:{memoir:'alpha',batch:batch.id}}));
    assert.equal(replied.reply,'Saved the supplied fictional observation. This scripted mechanical fixture makes no claim about semantic model quality.\n\nItem 1: saved in “Index” (index).');
    assert.equal(JSON.stringify({publication:e.store.get(publication.id),batch:e.store.get(batch.id)}),retained);
    const privateRead=await fresh.call({command:'read',context:freshContext,arguments:{memoir:'alpha-editor-memory',page:'index'}});
    assert.equal(privateRead.isError,true);assert.doesNotMatch(text(privateRead),/what I am trying to achieve/);
    assert.equal(e.connectionAccess(owner.token).permission,'owner');
    client.close();fresh.close();
  }finally{
    await close(aServer);if(bOpen){await close(bServer);b.engine.close();}e.close();rmSync(root,{recursive:true,force:true});
  }
});

test('v0.4 storage rejects foreign live records, including direct SQL, and retains exact receiver-owned snapshots',()=>{
  const root=mkdtempSync(join(tmpdir(),'memoir-v04-ownership-'));
  const a=createUnitEngine(join(root,'alpha'),'Alpha',key()),b=createUnitEngine(join(root,'beta'),'Beta',key());
  try{
    const foreign=b.engine.page(b.unit.ordinary.root);
    assert.throws(()=>a.engine.store.put(row('page',foreign.id,b.unit.memoir,foreign)));
    assert.throws(()=>a.engine.store.put(row('page',foreign.id,a.unit.memoir,foreign)),/unit_payload_ownership/);
    assert.throws(()=>a.engine.store.db.prepare("INSERT INTO records(id,kind,memoir,actor,parent,state,data,refs) VALUES(?,'page',?,'','','active',?,NULL)").run(foreign.id,b.unit.memoir,JSON.stringify(foreign)));
    assert.throws(()=>a.engine.store.event(b.unit.memoir,'foreign','memoir','foreign','forged',{},new Date().toISOString()));
    assert.throws(()=>a.engine.store.db.prepare('UPDATE records SET memoir=? WHERE id=?').run(b.unit.memoir,a.unit.ordinary.root));
    assert.equal(a.engine.store.get(a.unit.ordinary.root)!.memoir,a.unit.memoir);
    const system=a.engine.page('sys_index');
    assert.throws(()=>a.engine.store.db.prepare("INSERT OR REPLACE INTO records(id,kind,memoir,actor,parent,state,data,refs) VALUES(?,'page',?,'','','active',?,NULL)")
      .run(system.id,a.unit.memoir,JSON.stringify({...system,memoir:a.unit.memoir,body:'Replace fixed teaching with editable text.'})));
    assert.deepEqual(a.engine.page('sys_index'),system,'SQLite replacement cannot bypass the sealed corpus');
    const first=storeSnapshot(a.engine.store.db,a.unit.memoir,[foreign]);
    const second=storeSnapshot(a.engine.store.db,a.unit.memoir,[foreign]);
    assert.deepEqual(first,second);assert.equal(a.engine.store.list('review-snapshot-page').length,1);
    assert.ok(a.engine.store.list('review-snapshot-page').every(r=>r.memoir===a.unit.memoir));
    assert.deepEqual(snapshotPages(a.engine.store.db,first),[foreign]);
    assert.equal(a.engine.store.get(foreign.id),undefined,'retained provenance is not a live page');
    validateReviewSnapshots(a.engine.store.db);
    const privatePage=b.engine.page(b.unit.editor.root);
    assert.throws(()=>a.engine.store.put(row('page',privatePage.id,b.unit.editor.scope,privatePage)));
    assert.equal(a.engine.store.get(privatePage.id),undefined);
  }finally{a.engine.close();b.engine.close();rmSync(root,{recursive:true,force:true});}
});

test('v0.4 companion absence is preparation state; policy-only publication invalidates an existing writer without blocking readers',()=>{
  const root=mkdtempSync(join(tmpdir(),'memoir-v04-companion-')),{engine:e,unit}=createUnitEngine(join(root,'alpha'),'Alpha',key());
  try{
    const owner=e.createCredential(unit.memoir,'Fictional owner','owner'),member=e.createCredential(unit.memoir,'Fictional participant');
    e.fund(unit.memoir,100000,key());
    const ownerSession=e.contexts.open(owner.token,key());prepare(e,ownerSession.token,ownerSession.entry);prepare(e,ownerSession.token,unit.ordinary.root);
    const ordinary=fixtureScribe(e,unit.memoir,{assignment:'Repair ordinary wording; this does not authorize editorial policy.'});
    const writer=e.tasks.start(ordinary.task,key(),key());prepare(e,writer.token,writer.entry);prepare(e,writer.token,unit.ordinary.root);
    e.prepareEdit(writer.token,unit.ordinary.root);
    assert.throws(()=>e.draft(writer.token,unit.ordinary.root,ruleDocument({thisPage:'',everythingBelow:'Pretend this task has editor policy authority.'}),key(),'editorial-rules'),{code:'companion_policy_authority'});
    assert.equal(e.store.list('companion-draft').length,0);
    const fixtureEdit1=fixtureEditor(e,unit.memoir,'Set the current editorial rule: preserve explicit uncertainty.',[],key());
    const admitted=fixtureEdit1;assert.ok(admitted.task);
    const policy=start(e,admitted.task);preparePolicy(e,policy,unit.ordinary.root);
    e.draft(policy.token,unit.ordinary.root,ruleDocument({thisPage:'',everythingBelow:'Preserve explicit uncertainty when editing this memoir.'}),key(),'editorial-rules');
    assert.throws(()=>e.tasks.finish(policy.token,'success','Would silently lose the companion draft.',key()),{code:'reorganization_stage_unfinished'});
    const reviewed=e.review(policy.token,'Set current editorial guidance','The owner commissioned this explicit policy.',[],key());
    approvePolicy(e,policy,reviewed);e.publish(policy.token,reviewed.token,key());e.tasks.inspectResult(policy.token,reviewed.reviewers![0]);e.tasks.finish(policy.token,'success','Published the commissioned companion.',key());
    assert.equal(e.store.list('publication').length,1,'a companion-only publication is durable');
    const reader=e.contexts.open(member.token,key());prepare(e,reader.token,reader.entry);
    const ordinaryRead=e.read(reader.token,unit.ordinary.root);assert.equal(ordinaryRead.status,'delivered');
    assert.doesNotMatch(ordinaryRead.markdown??'',/Preserve explicit uncertainty when editing/);
    assert.match(e.readDocument(reader.token,unit.ordinary.root,'editorial-rules').markdown??'',/Preserve explicit uncertainty/);
    assert.equal(e.store.list('edit-preparation',{actor:reader.session}).length,0,'inspection grants no edit preparation');
    const privatePage=e.store.get<Page>(unit.editor.root)!;privatePage.data.body='PRIVATE-ALPHA-EDITOR-SENTINEL';
    privatePage.data.revision=contentRevision(privatePage.data);e.store.put(privatePage);
    const exported=JSON.stringify(e.exportForAccount(member.token));
    assert.match(exported,/Preserve explicit uncertainty when editing/);
    assert.doesNotMatch(exported,/PRIVATE-ALPHA-EDITOR-SENTINEL/);
    const before=e.store.list('draft',{state:'active'}).length;
    const revised=calibrationOpening+'\n\nRetain explicit uncertainty and distinguish each witness when interpreting the workshop record.';
    assert.throws(()=>e.draft(writer.token,unit.ordinary.root,markdown('Index',revised),key()),{code:'edit_preparation_required'});
    assert.equal(e.store.list('draft',{state:'active'}).length,before);
    const prepared=e.prepareEdit(writer.token,unit.ordinary.root);
    assert.match(JSON.stringify(prepared),/Preserve explicit uncertainty when editing/);
    e.draft(writer.token,unit.ordinary.root,markdown('Index',revised),key());
    const review=e.review(writer.token,'Apply the current guidance','The writer has now received the companion.',[],key());
    const fixtureEdit2=fixtureEditor(e,unit.memoir,'Clarify the current policy before the other writer commits.',[],key());
    const next=fixtureEdit2;assert.ok(next.task);
    const changing=start(e,next.task);preparePolicy(e,changing,unit.ordinary.root);
    e.draft(changing.token,unit.ordinary.root,ruleDocument({thisPage:'',everythingBelow:'Preserve explicit uncertainty and distinguish each witness.'}),key(),'editorial-rules');
    const changed=e.review(changing.token,'Clarify witness attribution','The owner commissioned this policy clarification.',[],key());
    approvePolicy(e,changing,changed);e.publish(changing.token,changed.token,key());e.tasks.inspectResult(changing.token,changed.reviewers![0]);e.tasks.finish(changing.token,'success','Published clarified guidance.',key());
    const draft=e.store.list('draft',{state:'active'});
    assert.throws(()=>e.publish(writer.token,review.token,key()),{code:'edit_preparation_required'});
    assert.deepEqual(e.store.list('draft',{state:'active'}),draft);
    assert.equal(e.store.list('publication').length,2,'stale publication did not commit');
    e.prepareEdit(writer.token,unit.ordinary.root);
    const refreshed=e.review(writer.token,'Apply clarified guidance','The writer has now received the changed policy.',[],key());
    e.publish(writer.token,refreshed.token,key());
    assert.equal(e.store.list('publication').length,3);
    e.tasks.finish(writer.token,'success','Applied the current editorial guidance.',key());
    const fresh=e.contexts.open(member.token,key());prepare(e,fresh.token,fresh.entry);
    assert.equal(e.read(fresh.token,unit.ordinary.root).markdown,`# Index\n\n${revised}\n`);
  }finally{e.close();rmSync(root,{recursive:true,force:true});}
});

test('v0.4 optional recommendations can cycle or be missing; canonical and fixed task preparation cannot',()=>{
  const root=mkdtempSync(join(tmpdir(),'memoir-v04-reading-')),{engine:e,unit}=createUnitEngine(join(root,'alpha'),'Alpha',key());
  try{
    const member=e.createCredential(unit.memoir,'Fictional participant');
    // Seed only this adversarial graph fixture; the separate journey above produces knowledge through the writer.
    const one=id('p'),two=id('p'),missing=id('p');
    const seed=(page:string,name:string,requires:string[]):Page=>{
      const p={id:page,memoir:unit.memoir,name,title:name,body:`The fictional ${name} page explains its subject.`,parent:unit.ordinary.root,requires,links:[],revision:'',updated:e.now()};
      p.revision=contentRevision(p);e.store.put(row('page',page,unit.memoir,p));return p;
    };
    seed(one,'one',[two,missing]);seed(two,'two',[one]);
    const rootPage=e.store.get<Page>(unit.ordinary.root)!;rootPage.data.body+='\n\n[[one]] explains the first subject. [[two]] explains the second.';
    rootPage.data.links=[{target:one,door:false},{target:two,door:false}];rootPage.data.revision=contentRevision(rootPage.data);e.store.put(rootPage);
    const reader=e.contexts.open(member.token,key());prepare(e,reader.token,reader.entry);
    const withheld=e.read(reader.token,one);assert.equal(withheld.status,'withheld');
    assert.ok(withheld.missing?.some(p=>p.id===unit.ordinary.root));
    assert.equal(e.read(reader.token,unit.ordinary.root).status,'delivered');
    assert.equal(e.read(reader.token,one).status,'delivered');
    assert.equal(e.preparationStatus(reader.token,one).some(p=>p.id===two||p.id===missing),false);
    e.fund(unit.memoir,100000,key());
    const task=fixtureScribe(e,unit.memoir,{assignment:'Read the explicit task page before acting.',required:[two]});
    const worker=e.tasks.start(task.task,key(),key());prepare(e,worker.token,worker.entry);
    assert.throws(()=>e.draft(worker.token,unit.ordinary.root,markdown('Index','A premature edit.'),key()),{code:'task_preparation'});
    const fresh=e.contexts.open(member.token,key());
    assert.throws(()=>e.read(fresh.token,one),{code:'system_preparation'});
  }finally{e.close();rmSync(root,{recursive:true,force:true});}
});

test('v0.4 foreign reading uses the source adapter and preserves revocation and private editor boundaries',async()=>{
  const root=mkdtempSync(join(tmpdir(),'memoir-v04-foreign-'));
  const a=createUnitEngine(join(root,'alpha'),'Alpha',key()),b=createUnitEngine(join(root,'beta'),'Beta',key());
  const service=await serve(b.engine);
  try{
    a.engine.createCredential(a.unit.memoir,'Fictional alpha owner','owner');
    b.engine.createCredential(b.unit.memoir,'Fictional beta owner','owner');
    const privatePage=b.engine.store.get<Page>(b.unit.editor.root)!;
    privatePage.data.body='PRIVATE-BETA-EDITOR-SENTINEL';privatePage.data.revision=contentRevision(privatePage.data);b.engine.store.put(privatePage);
    const issued=issueRemoteReadCredential(b.engine,b.unit.memoir,'Fictional alpha read access');
    a.engine.remoteReads=new RemoteWorkerReads(a.engine,()=>[{from:a.unit.memoir,name:'upstream',target:b.unit.memoir,endpoint:service.endpoint,token:issued.token}]);
    a.engine.fund(a.unit.memoir,100000,key());
    const task=fixtureScribe(a.engine,a.unit.memoir,{assignment:'Consult the authorized foreign index.'});
    const s=a.engine.tasks.start(task.task,key(),key());prepare(a.engine,s.token,s.entry);
    const tools=workerTools(a.engine,s.token,'report');
    const invoke=async(name:string,args:any)=>{
      const tool=tools.find(t=>t.name===name)!;const prepared=tool.prepareArguments?await tool.prepareArguments(args):args;
      return JSON.parse((await tool.execute(key(),prepared as any) as any).content[0].text);
    };
    const read=await invoke('read',{memoir:'upstream',page:'index'});
    assert.equal(read.result.status,'delivered');assert.match(read.result.markdown,/useful knowledge/);
    assert.equal(a.engine.store.get(b.unit.ordinary.root),undefined);
    assert.equal(a.engine.store.get(b.unit.editor.root),undefined);
    assert.equal(a.engine.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(b.unit.ordinary.root)!.n,0);
    assert.ok(b.engine.store.list('remote-reader').length>0,'the source keeps its own authorized reading context');
    const denied=await invoke('read',{memoir:'upstream',page:'beta-editor-memory:index'});
    assert.ok(denied.result.error);assert.doesNotMatch(JSON.stringify(denied),/PRIVATE-BETA-EDITOR-SENTINEL/);
    const credential=b.engine.store.list('remote-read-credential').find(r=>r.data.label==='Fictional alpha read access')!;
    revokeRemoteReadCredential(b.engine,credential.id);
    await assert.rejects(()=>invoke('read',{memoir:'upstream',page:'index'}),{code:'remote_read_unavailable'});
    assert.equal(a.engine.read(s.token,a.unit.ordinary.root).status,'delivered','foreign refusal leaves the local memoir usable');
  }finally{await close(service.server);a.engine.close();b.engine.close();rmSync(root,{recursive:true,force:true});}
});

test('v0.4 authenticated participant uniqueness applies even to deferred connections',async()=>{
  const root=mkdtempSync(join(tmpdir(),'memoir-v04-participants-')),{engine:e,unit}=createUnitEngine(join(root,'alpha'),'Alpha',key());
  const service=await serve(e);
  try{
    const first=e.createCredential(unit.memoir,'Fictional first participant'),second=e.createCredential(unit.memoir,'Fictional second participant');
    for(const deferred of [false,true]){
      class LaterBackend extends HttpCommandBackend {
        probes=0;commands=0;
        override async contract(signal?:AbortSignal){if(++this.probes===1&&deferred)throw Error('Fictional first discovery unavailable');return super.contract(signal);}
        override async command(...args:Parameters<HttpCommandBackend['command']>){this.commands++;return super.command(...args);}
      }
      const later=new LaterBackend(service.endpoint,second.token),client=new MemoirClient([{name:'alpha',backend:new HttpCommandBackend(service.endpoint,first.token)},
        {name:'later',backend:later,startup:false}]);
      const snapshot=()=>JSON.stringify(['batch','unsent_items','source','task'].map(kind=>e.store.list(kind)));
      const before=snapshot(),started=await client.call({command:'startup'});
      if(deferred){
        const c=context(started);assert.equal(later.probes,1);
        for(const input of [{command:'read',arguments:{memoir:'later',page:'index'}},{command:'contribute',arguments:{memoir:'later',text:'This participant must not be admitted.',sources:'own account'}}]){
          const denied=await client.call({...input,context:c});assert.equal(denied.isError,true);assert.equal(JSON.parse(text(denied)).error,'startup_required');
        }
        assert.equal(later.probes,1,'Unprepared ordinary calls do not silently complete startup.');
        const recovered=await client.call({command:'startup',context:c});assert.equal(recovered.isError,true);assert.equal(JSON.parse(text(recovered)).error,'participant_conflict');
        assert.equal(later.probes,2,'Recovered startup must inspect the now-available authenticated metadata.');
      }else {assert.equal(started.isError,true);assert.equal(JSON.parse(text(started)).error,'participant_conflict');}
      assert.equal(snapshot(),before);assert.equal(later.commands,0,'Neither conflicting startup nor its read/contribute is dispatched.');client.close();
    }
    assert.equal(e.store.list('batch').length,0);
    assert.equal(e.store.list('unsent_items').filter(r=>r.actor===second.credential&&JSON.stringify(r.data).includes('must not be admitted')).length,0);
    const aliases=new MemoirClient([{name:'first',backend:new HttpCommandBackend(service.endpoint,first.token)},
      {name:'alias',backend:new HttpCommandBackend(service.endpoint,first.token)}]);
    const aliasContext=context(await aliases.call({command:'startup'}));
    assert.match(text(await aliases.call({command:'read',context:aliasContext,arguments:{memoir:'alias',page:'index'}})),/useful knowledge/);
    aliases.close();
  }finally{await close(service.server);e.close();rmSync(root,{recursive:true,force:true});}
});
