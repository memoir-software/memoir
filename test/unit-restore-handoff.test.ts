import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {createAssistantMessageEventStream,type Api,type Model,type AssistantMessage} from '@earendil-works/pi-ai';
import {openUnitEngine} from '../src/unit.ts';
import {prepareUnitRestore,restoreUnit} from '../src/unit-restore.ts';
import {inspectHandoverDatabase} from '../src/unit-handover-files.ts';
import {runDurableWorker} from '../src/durable-runner.ts';
import {fileDigest} from '../src/snapshot-files.ts';
import {resolveHandle} from '../src/handles.ts';
import type {InferenceStream} from '../src/inference-attempt.ts';
import type {Engine} from '../src/engine/core.ts';
import {row,id} from '../src/store.ts';
import {setupUnit,prepare} from './native-helpers.ts';
import {attachFixtureResources,worker,markdown} from './helpers.ts';
const key=()=>crypto.randomUUID();
const model:Model<Api>={id:'closed-handoff-script',name:'Fictional handoff',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
type Action={name:string;arguments:any;error?:string};
type Step=(previous:any,context:any)=>Action;
const call=(name:string,args:any,error?:string):Step=>()=>({name,arguments:args,error});
function scripted(steps:Step[],trace:any[]):InferenceStream {
  let step=0,last:Action|undefined;
  return (_model,context)=>{
    const result=context.messages.findLast((m:any)=>m.role==='toolResult') as any;
    const previous=result&&JSON.parse(result.content[0].text);
    trace.push({step,previous});
    assert.equal(previous?.error,last?.error,JSON.stringify(previous));
    let action:Action|undefined;
    try{action=steps[step++]?.(previous,context);assert.ok(action,'Script must explicitly close its session');}
    catch(error){trace.push({error:String(error),stack:(error as Error).stack});throw error;}
    last=action;
    const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:`handoff-${step}`,name:action.name,arguments:action.arguments}],api:model.api,provider:model.provider,model:model.id,
      usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
    const out=createAssistantMessageEventStream();out.push({type:'done',reason:'toolUse',message});return out;
  };
}
async function run(e:Engine,task:string,directory:string,steps:Step[]) {
  const trace:any[]=[];
  const result=await runDurableWorker(e,task,{model,thinkingLevel:'medium',maxCalls:30,contextCeiling:100000,charge:()=>1,stream:scripted(steps,trace),durable:{storageDir:join(directory,'durable'),lostRequestCharge:1}});
  assert.notEqual(result.state,'fault',JSON.stringify(trace));return result;
}
const logical=(e:Engine)=>Object.fromEntries(e.store.db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(r=>[String(r.name),e.store.db.prepare(`SELECT * FROM "${String(r.name).replaceAll('"','""')}" ORDER BY rowid`).all()]));

async function fixture() {
  const f=setupUnit(()=> '2026-10-07T12:00:00.000Z'),{e,m}=f,hostPath=join(f.root,'resources.sqlite');
  attachFixtureResources(e,hostPath);e.setResource('simulation',true);
  const source=e.admitSource(m.memoir,f.owner.credential,'Fictional supplier','Return the stands by October 6; no later outcome is supplied.');
  const privateSource=e.admitSource(m.editor,f.owner.credential,'Private editor evidence','EXACT PRIVATE EDITOR EVIDENCE');
  const body=`The workshop retains its last-known outstanding preparations. This record helps a volunteer distinguish a dated request from evidence that the requested action was completed. The practical detail below remains tied to its original testimony, so a later reader can inspect what was actually supplied instead of treating the passage of time as proof of an outcome. Subsequent observations may qualify or replace the current understanding, while the earlier request remains available as history. The page provides that context before presenting the particular outstanding preparation.\n\nReturn the stands by 2026-10-06.[^1] #remind/2026-10-07\n\n[^1]: ${source}`;
  function seed(scope:string,page:string,text:string,sources:string[]) {
    const w=worker(e,scope,undefined,'report');prepare(e,w.token,page);e.prepareEdit(w.token,page);
    for(const source of sources)e.sourceRead(w.token,source);
    e.draft(w.token,page,markdown('Index',text),key());const review=e.review(w.token,'Retain fictional preparation','Keep exact evidence and uncertainty.',sources,key());
    const publication=e.publish(w.token,review.token,key()).publication;e.tasks.finish(w.token,'success','Saved fictional evidence.',key());return publication;
  }
  const publication=seed(m.memoir,m.index,body,[source]);
  seed(m.editor,f.unit.editor.root,`Private management retains the exact earlier evidence for future editorial tasks. This record helps a new editor understand which material was supplied and which conclusions remain uncertain. It keeps the private account separate from the ordinary workshop pages, so a public reader cannot infer access to this reasoning from a public publication. Later editorial sessions can use the retained evidence to reconsider a choice without repeating the earlier investigation or inventing an outcome. The note below preserves the original statement within that private context.[^1]\n\n[^1]: ${privateSource}`,[privateSource]);
  const member=e.createCredential(m.memoir,'Fictional participant'),task=e.tasks.launchDatedReview(m.memoir,key()).task!;
  const assignment=e.store.get(task)!.data.assignment,handoff='Inspect retained source history next; no later outcome has been inferred.';
  const draft=markdown('Index',e.page(m.index).body+'\n\nThe later outcome still needs evidence.');
  let info:any,reviewToken='',deliveredAssignment='';
  const first=await run(e,task,f.directory,[(previous,context)=>{deliveredAssignment=JSON.parse(context.messages.find((m:any)=>m.role==='user').content).assignment;return {name:'read',arguments:{page:'index'}};},call('dated_review',{}),previous=>{info=previous;return {name:'source_read',arguments:{source}};},
    call('edit_prepare',{page:'index'}),call('draft_write',{page:'index',markdown:draft}),
    call('publication_review',{summary:'Retain uncertainty',explanation:'The retained source supplies no later outcome.',sources:[source]}),
    previous=>{assert.ok(previous.token);reviewToken=previous.token;return {name:'session_handoff',arguments:{text:handoff}};}]);
  assert.equal(first.state,'pending',JSON.stringify(e.store.list('incident')));
  const runner=e.store.get(first.run)!,session=runner.data.session;
  assert.equal(runner.data.owner,null);assert.equal(runner.state,'pending');assert.equal(e.store.get(session)!.state,'handed_off');
  assert.equal(e.store.get(task)!.data.activeSession,null);assert.equal(e.store.get(task)!.data.reserved,undefined);
  assert.equal(existsSync(runner.data.durable.file),false);assert.deepEqual(readdirSync(join(f.directory,'durable')),[],'normal runner cleanup removed the ended family');
  const request={memoir:m.memoir,generation:1,operation:'closed-handoff-restore',processesStopped:true as const,destination:join(f.root,'recovery')};
  return {...f,hostPath,member,source,privateSource,publication,task,assignment,deliveredAssignment,handoff,draft,info,reviewToken,first,session,request};
}

test('native durable dated-review handoff survives exact restore and continues the same task with fresh preparation',async()=>{
  const f=await fixture();let e=f.e;
  try {
    const before=logical(e),drafts=e.store.list('draft'),history=e.store.db.prepare('SELECT * FROM history_order ORDER BY seq').all();
    assert.throws(()=>inspectHandoverDatabase(e.store.db,f.unit),{code:'handover_unsettled'},'the identical handoff remains ineligible for movement');
    e.close();e=openUnitEngine(f.directory);attachFixtureResources(e,f.hostPath);
    assert.equal(e.tasks.launchDatedReview(f.m.memoir,key()).task,null,'reopen cannot duplicate the fixed assignment');e.close();
    const captured=prepareUnitRestore(f.directory,f.request),snapshot=fileDigest(join(f.request.destination,'snapshot.sqlite'));
    writeFileSync(f.path,'Fictional raw damaged database');
    assert.equal(restoreUnit(f.directory,{...f.request,commitment:captured.commitment}).state,'active');
    assert.equal(readFileSync(join(f.request.destination,'preserved','unit.sqlite'),'utf8'),'Fictional raw damaged database');
    assert.equal(readFileSync(join(f.request.destination,'displaced','unit.sqlite'),'utf8'),'Fictional raw damaged database');
    assert.equal(fileDigest(join(f.request.destination,'snapshot.sqlite')),snapshot);
    e=openUnitEngine(f.directory);attachFixtureResources(e,f.hostPath);
    assert.deepEqual(logical(e),before);assert.deepEqual(e.store.list('draft'),drafts);assert.deepEqual(e.store.db.prepare('SELECT * FROM history_order ORDER BY seq').all(),history);
    const member=e.contexts.open(f.member.token,'post-restore-member');prepare(e,member.token,member.entry);
    assert.throws(()=>e.sourceRead(member.token,f.privateSource),{code:'unavailable'});assert.throws(()=>e.read(member.token,f.unit.editor.root),{code:'unavailable'});
    const owner=e.contexts.open(f.owner.token,'post-restore-owner');prepare(e,owner.token,owner.entry);
    assert.match(e.sourceRead(owner.token,f.privateSource).content,/EXACT PRIVATE EDITOR EVIDENCE/);
    assert.match(e.sourceRead(member.token,f.source).content,/no later outcome/);
    assert.equal(e.publicationRead(member.token,f.publication).sources[0],f.source);
    let nextSession='';
    const next=await run(e,f.task,f.directory,[(previous,context)=>{
      const input=JSON.parse(context.messages.find((m:any)=>m.role==='user').content);
      assert.equal(resolveHandle(e.store,input.task),f.task);assert.equal(input.assignment,f.deliveredAssignment);assert.equal(e.store.get(f.task)!.data.assignment,f.assignment);assert.equal(input.handoff,f.handoff);
      nextSession=e.store.get(f.task)!.data.activeSession;assert.notEqual(nextSession,f.session);
      assert.equal(e.store.db.prepare('SELECT count(*) n FROM credits WHERE session=? AND page=?').get(nextSession,f.m.index)!.n,0);
      assert.equal(e.store.get(`${nextSession}:edit:${f.m.index}`),undefined);
      return {name:'publication_commit',arguments:{token:f.reviewToken},error:'unavailable'};
    },call('dated_review',{}),previous=>{assert.deepEqual(previous,f.info);return {name:'read',arguments:{page:'index'}};},
    call('draft_read',{page:'index'}),previous=>{assert.match(JSON.stringify(previous),/later outcome still needs evidence/);return {name:'source_read',arguments:{source:f.source}};},
    call('edit_prepare',{page:'index'}),call('draft_write',{page:'index',markdown:f.draft}),
    call('publication_review',{summary:'Preserve the last-known record',explanation:'Fresh context checked the retained source and draft; no later outcome is established.',sources:[f.source]}),
    previous=>({name:'publication_commit',arguments:{token:previous.token}}),
    call('task_finish',{outcome:'unable',completion:'No retained evidence establishes the later outcome; preserved the last-known record.'})]);
    assert.equal(next.state,'finished',JSON.stringify(e.store.list('incident')));assert.notEqual(next.run,f.first.run);
    assert.equal(e.store.get(f.task)!.data.allowance,undefined);assert.equal(e.store.get(f.task)!.data.outcome,'unable');
    assert.equal(e.store.get(f.task)!.data.draftOwner,f.session);assert.equal(e.store.list('session',{parent:f.task}).length,2);
    assert.equal(e.tasks.launchDatedReview(f.m.memoir,key()).task,null);assert.equal(e.store.list('incident').length,0);
    assert.ok(e.store.get(`${nextSession}:edit:${f.m.index}`));assert.deepEqual(readdirSync(join(f.directory,'durable')),[]);
  } finally {e.close();rmSync(f.root,{recursive:true,force:true});}
});

test('closed-handoff restore refuses unstarted, live, ambiguous, unknown and unsupported retained work',async()=>{
  const f=await fixture(),{e,unit}=f;
  try {
    const check=()=>inspectHandoverDatabase(e.store.db,unit,undefined,'restore-closed-handoff');
    assert.doesNotThrow(check);
    const task=e.store.get(f.task)!,session=e.store.get(f.session)!,runner=e.store.get(f.first.run)!,account=e.store.get(task.actor)!;
    const handoff=e.store.db.prepare("SELECT * FROM events WHERE subject=? AND type='handoff' ORDER BY seq DESC LIMIT 1").get(f.task)!;
    const changes:[string,()=>void][]=[
      ['active session',()=>{task.data.activeSession=f.session;e.store.put(task);}],['reservation',()=>{task.data.reserved=1;e.store.put(task);}],
      ['no handoff',()=>{task.data.handoff='';e.store.put(task);}],['wrong role',()=>{task.data.role='reorganization';e.store.put(task);}],
      ['wrong task owner',()=>{task.data.owner='other';e.store.put(task);}],['wrong draft owner',()=>{task.data.draftOwner='other';e.store.put(task);}],
      ['inactive account',()=>{account.state='retired';e.store.put(account);}],['wrong account memoir',()=>{account.memoir=unit.editor.scope;e.store.put(account);}],
      ['live session',()=>{session.state='active';e.store.put(session);}],['wrong session task',()=>{session.data.task='other';e.store.put(session);}],
      ['wrong session parent',()=>{session.parent='other';e.store.put(session);}],['wrong session account',()=>{session.data.account='other';e.store.put(session);}],
      ['wrong session memoir',()=>{session.memoir=unit.editor.scope;e.store.put(session);}],['wrong session actor',()=>{session.actor='other';e.store.put(session);}],
      ['missing handoff event',()=>{e.store.db.prepare('DELETE FROM events WHERE seq=?').run(handoff.seq);}],
      ['wrong handoff text',()=>{task.data.handoff='Unrecorded handoff';e.store.put(task);}],
      ['wrong handoff session',()=>{e.store.event(unit.memoir,task.actor,'memoir',task.id,'handoff',{session:'other',text:task.data.handoff},e.now());}],
      ['wrong handoff actor',()=>{e.store.event(unit.memoir,'other','memoir',task.id,'handoff',{session:session.id,text:task.data.handoff},e.now());}],
      ['live runner',()=>{runner.state='running';e.store.put(runner);}],['paused runner',()=>{runner.state='paused';e.store.put(runner);}],
      ['owned runner',()=>{runner.data.owner={pid:process.pid};e.store.put(runner);}],['wrong runner session',()=>{runner.data.session='other';e.store.put(runner);}],
      ['wrong runner task',()=>{runner.data.task='other';e.store.put(runner);}],['wrong runner actor',()=>{runner.actor='other';e.store.put(runner);}],
      ['missing runner',()=>{e.store.db.prepare('DELETE FROM records WHERE id=?').run(runner.id);}],
      ['duplicate runner',()=>{e.store.put({...runner,id:id('run')});}],['unsupported format',()=>{runner.data.durable.format='unsupported';e.store.put(runner);}],
      ['unknown usage',()=>{const usage=e.store.list('usage',{parent:f.task})[0];usage.state='unknown';e.store.put(usage);}],
      ['wrong usage task',()=>{const usage=e.store.list('usage',{parent:f.task})[0];usage.data.task='other';e.store.put(usage);}],
      ['wrong usage actor',()=>{const usage=e.store.list('usage',{parent:f.task})[0];usage.actor='other';e.store.put(usage);}],
      ['wrong usage memoir',()=>{const usage=e.store.list('usage',{parent:f.task})[0];usage.memoir=unit.editor.scope;e.store.put(usage);}],
      ['unknown usage state',()=>{const usage=e.store.list('usage',{parent:f.task})[0];usage.state='unrecognized';e.store.put(usage);}],
      ['nonfinite usage',()=>{const usage=e.store.list('usage',{parent:f.task})[0];usage.data.amount=NaN;e.store.put(usage);}],
      ['missing usage',()=>{e.store.db.prepare("DELETE FROM records WHERE kind='usage' AND parent=?").run(f.task);}],
      ['freeze',()=>{e.store.put(row('freeze',id('freeze'),unit.memoir,{}));}],
      ['unsupported remote',()=>{e.store.put(row('worker-remote',id('remote'),unit.memoir,{}));}],
      ['unstarted task',()=>{workerPending();}]
    ];
    function workerPending(){e.tasks.create(task.actor,unit.memoir,{role:'report',assignment:'Unstarted fictional assignment'},'simulation');}
    for(const [label,change] of changes){
      // Each corrupt scenario rolls back to the actual runner-produced baseline.
      e.store.db.exec('SAVEPOINT refusal');
      try{assert.throws(()=>{change();check();},label);}finally{e.store.db.exec('ROLLBACK TO refusal; RELEASE refusal');}
      // Store rows above are mutable JS values; restore them from durable truth.
      Object.assign(task,e.store.get(task.id));Object.assign(session,e.store.get(session.id));Object.assign(runner,e.store.get(runner.id));Object.assign(account,e.store.get(account.id));
      assert.doesNotThrow(check,label+' baseline');
    }
    e.close();writeFileSync(join(f.directory,'durable','retained.sqlite'),'Opaque current runtime',{mode:0o600});
    assert.throws(()=>prepareUnitRestore(f.directory,f.request),{code:'unit_restore_runtime_unsupported'});
  } finally {e.close();rmSync(f.root,{recursive:true,force:true});}
});
