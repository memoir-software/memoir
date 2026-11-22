import {fixtureEditor} from '../tools/fixture-editor.ts';
import { Engine } from '../src/engine/core.ts';
import {HostState} from '../src/host-state.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runDurableWorker,type DurableRunnerOptions } from '../src/durable-runner.ts';
import { fixtureScribe } from '../tools/fixture-scribe.ts';
export { fixtureScribe };
import { Dispatcher,type DispatcherOptions } from '../src/dispatcher.ts';
import { FifoScheduler,type Scheduler,type WorkKind } from '../src/scheduler.ts';
import {DatabaseSync} from 'node:sqlite';
import {convertToContentStore,toVersion2} from '../src/content-migration.ts';
import {row,id} from '../src/store.ts';
import {contentRevision} from '../src/pages.ts';
import {fixtureTeaching} from './fixture-teaching.ts';
import {setupUnit} from './native-helpers.ts';
export {fixtureTeaching};
/** A fixture database as the last version 2 release stored it, its
 * once-per-database conversions done, on the caller's connection: for tests of
 * what converting version 2 does. A test removes the marker it exercises. */
export function asVersion2(db:DatabaseSync){
  db.exec('BEGIN');
  try{
    toVersion2(db);
    db.prepare("INSERT OR IGNORE INTO config VALUES('report-names','1'),('page-names',?),('writing-guidance',?)").run(JSON.stringify({memoirs:{}}),JSON.stringify({founded:[]}));
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
}
/** Converts a closed version 2 database as the routine update does, with the
 * once-per-database conversions version 2 ran on opening. */
export const convertVersion2=(path:string)=>convertToContentStore(path);
/** Explicit fictional resource composition; no portable Store fallback. */
export function attachFixtureResources(e:Engine,hostPath:string) {
  const host=new HostState(hostPath);e.attachResourceState(host);
  const close=e.close.bind(e);let closed=false;
  e.close=()=>{if(closed)return;closed=true;try{close();}finally{host.close();}};
  return host;
}
/** The common ordinary fixture uses the same descriptor-bound model as runtime. */
export function setup(now?:()=>string,options:Parameters<typeof setupUnit>[1]={}) {
  const fixture=setupUnit(now,options),{e}=fixture,hostPath=join(fixture.root,'host.sqlite');
  const host=attachFixtureResources(e,hostPath);e.attachFeedbackState(host);e.setResource('simulation',true);
  const a={account:fixture.owner.credential,token:fixture.owner.token};
  return {...fixture,a,hostPath};
}
/** Run one worker session on the runner, keeping its Pi Durable files beside
 * the test database; a lost request is charged 1 unless the test says
 * otherwise. */
export type WorkerOptions=Omit<DurableRunnerOptions,'durable'>&{durable?:DurableRunnerOptions['durable']};
export function runWorker(e:Engine,task:string,options:WorkerOptions) {
  const location=e.store.db.location();
  return runDurableWorker(e,task,{...options,durable:options.durable??{storageDir:join(location?dirname(location):mkdtempSync(join(tmpdir(),'memoir-test-')),'durable'),lostRequestCharge:1}});
}
export {prepare} from './preparation.ts';
import {prepare} from './preparation.ts';
/** A running scribe session, answering a batch when one is named. */
export function worker(e:Engine,memoir:string,batch?:string,role:'memory'|'report'='report') {
  const t=batch?e.tasks.launchBatch(batch,crypto.randomUUID()):fixtureScribe(e,memoir,{assignment:'Integrate supplied fictional evidence and report the outcome.'});
  const s=e.tasks.start(t.task,crypto.randomUUID(),crypto.randomUUID());prepare(e,s.token,s.entry);
  for(const page of s.required)prepare(e,s.token,page);
  return {...s,task:t.task};
}
/** Publish a fresh memory writer's rewrite of an existing page: new pages
 * hold at most 4,000 prose characters, so oversized fixtures grow later. */
export function extendPage(e:Engine,memoir:string,page:string,text:string) {
  const w=worker(e,memoir);prepare(e,w.token,page);e.prepareEdit(w.token,page);e.draft(w.token,page,text,crypto.randomUUID());
  e.publish(w.token,e.review(w.token,'Grow fixture','Extend the fictional fixture page.',[],crypto.randomUUID()).token,crypto.randomUUID());e.tasks.finish(w.token,'success','Saved.',crypto.randomUUID());
}
/** Confirm the fixture report without a publication or editorial issue. */
export function confirmAll(e:Engine,token:string,reason='This fixture saves nothing.') {
  const t=e.store.get(e.session(token).data.task!)!,p=e.store.get(t.data.batch)!;
  for(const {item} of p.data.items)e.batches.confirm(token,{item,result:'unchanged',reason},crypto.randomUUID());
}
/** Complete a report with one retained quality observation, independent of publication. */
export function answerReport(e:Engine,memoir:string,batch:string,disposition:'handled'|'attention'='attention',text='A broader decision needs editorial attention.') {
  const w=worker(e,memoir,batch,'report'),page=e.memoir(memoir).data.index as string;
  prepare(e,w.token,page);e.batches.read(w.token);
  const issue=e.batches.issue(w.token,{page,observation:text,outcome:disposition==='handled'?'Locally handled.':'Editorial judgment remains.'},crypto.randomUUID()).issue;
  confirmAll(e,w.token,'Recorded the observation.');e.tasks.finish(w.token,'success','Returned findings.',crypto.randomUUID());
  return issue;
}
/** A running editor task with a fictional maintenance trigger. */
export function editor(e:Engine,memoir:string,_token:string) {
  const key=()=>crypto.randomUUID(),l=fixtureEditor(e,memoir),s=e.tasks.start(l.task,key(),key());prepare(e,s.token,s.entry);for(const page of s.required)prepare(e,s.token,page);
  return {...s,task:l.task};
}
/** A started direct editor, past its source check and
 * protecting the given pages: the one writer that may change requires. */
export function commissioned(e:Engine,memoir:string,owner:string,protect:string[]=[]) {
  const key=()=>crypto.randomUUID();
  const fixtureEdit1=fixtureEditor(e,memoir,'Rebalance the fictional preparation.',[],key());
  const task=fixtureEdit1.task!,s=e.tasks.start(task,key(),key());
  prepare(e,s.token,s.entry);for(const page of [...s.required,...protect])prepare(e,s.token,page);
  e.tasks.scratchpad(s.token,'Rebalance the fictional preparation as assigned.',key());
  e.reorganizationCheck(s.token,{original:'Fictional sources checked.',preservation:'Meaning preserved.',connections:'Connections checked.'},key());
  if(protect.length)e.reorganizationProtect(s.token,protect,false,key());
  return {...s,task};
}
/** Publish a page's requirements through a direct editorial stage
 * and its approving reviewer, for fixtures that need the publication. */
export function publishRequires(e:Engine,memoir:string,owner:string,page:string,requires:string[]) {
  const key=()=>crypto.randomUUID(),checks={original:'Fictional sources checked.',preservation:'Meaning preserved.',connections:'Connections checked.'};
  const w=commissioned(e,memoir,owner,[page]),p=e.store.get<any>(page)!.data;for(const r of requires)prepare(e,w.token,r);
  e.prepareEdit(w.token,page);e.draft(w.token,page,markdown(p.title,p.body,requires),key());
  const r=e.review(w.token,'Require shared context','The page assumes it.',[],key()),v=e.tasks.start(r.reviewers![0],key(),key());prepare(e,v.token,v.entry);
  const packet=e.reviewStage(v.token);
  const read=(version:'old'|'proposed',id:string)=>{let result=e.reviewPage(v.token,version,id);if(result.status==='withheld'){for(const q of result.missing!)read(version,q.id);result=e.reviewPage(v.token,version,id);}};
  for(const version of ['old','proposed'] as const)for(const q of packet[version])read(version,q.id);
  e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Checked.',key());
  const publication=e.publish(w.token,r.token,key()).publication;e.tasks.finish(w.token,'success','Published.',key());
  return publication;
}
/** Fixture: give a published page requirements directly, standing in for
 * the direct editorial operation that alone may change them. */
export function seedRequires(e:Engine,page:string,requires:string[]) {
  e.store.transaction(()=>{
    const p=e.store.get<any>(page)!,data={...p.data,requires,updated:e.now()};data.revision=contentRevision(data);p.data=data;e.store.put(p);
    e.store.put(row('revision',id('rev'),p.memoir,{page:data,reason:'fixture-requirements'},'',page));
  });
}
export function markdown(title:string,body:string,requires:string[]=[]) {
  return `---\nrequires: ${JSON.stringify(requires)}\n---\n# ${title}\n\n${body}`;
}
// Background for fictional workshop drafts whose assertions exercise another contract.
export const workshopOpening = 'The workshop keeps a written record so that people returning after a break can find the decisions made during their absence. Volunteers arrive with different responsibilities and use these notes to prepare for the parts of the work they share. Each subject records the context that helps a new participant understand why a decision mattered at the time. Later entries may record a change, along with the circumstances that led to it. The record preserves earlier decisions so that a reader can see how the shared work developed over time.';

/** Build a current draft fixture while preserving the supplied body verbatim. */
export function workshopMarkdown(title:string,body:string,requires:string[]=[]) {
  return markdown(title,workshopOpening+'\n\n'+body,requires);
}
/** Admit a fictional source to the context's memoir directly, as a fixture. */
export function source(e:Engine,token:string,title:string,content:string,memoir?:string) {
  const s=e.session(token);return e.admitSource(memoir??s.memoir,s.actor,title,content);
}
/** Send one batch through the unsent items, as an outside AI does. */
function sendOne(e:Engine,token:string,kind:'report',text:string,sources:{title:string;content:string}[],pages:string[]) {
  const s=e.session(token),key=()=>crypto.randomUUID();
  for(const x of sources)e.unsent.source(token,s.memoir,x,key());
  e.unsent.add(token,s.memoir,{kind,text,pages},key());
  const sent=e.unsent.send(token,s.memoir,key()),p=e.store.get(sent.batches[0].batch)!;
  return {batch:p.id,sources:p.data.sources as string[]};
}
export function sendMemory(e:Engine,token:string,text:string,options:{source?:{title:string;content:string};pages?:string[]}={}) {
  return sendOne(e,token,'report',text,[options.source??{title:'Fictional testimony',content:text}],options.pages??[]);
}
export function sendReport(e:Engine,token:string,text:string,options:{sources?:{title:string;content:string}[];pages?:string[]}={}) {
  return sendOne(e,token,'report',text,options.sources??[],options.pages??[]);
}
/** The processor's dispatcher over one memoir and, when it is ordinary, its
 * private editor memory, with one allowance for every kind of work.
 * Without a memoir it covers every memoir in the store, without editor cycles. */
export function dispatcher(e:Engine,memoir:string|undefined,run:DispatcherOptions['run'],onError:DispatcherOptions['onError'],options:Partial<DispatcherOptions>={}) {
  const home=memoir?e.store.get(memoir)!.data:undefined,ordinary=memoir&&home.kind==='ordinary'?[memoir]:[];
  const memoirs=!memoir?e.store.list('memoir').map(m=>m.id):home.kind==='ordinary'?[memoir,home.editor]:[memoir];
  return new Dispatcher(e,{memoirs,ordinary,capacity:8,run,onError,...options});
}
/** The earliest batch of a lane the dispatcher would launch, if any. */
export function pendingBatch(e:Engine,memoir:string,role:'memory'|'report') {
  return e.work.pending([memoir],[]).pending.find(w=>w.kind==='batch'&&w.role===role)?.id;
}
/** First in, first out, leaving the named kinds of work pending: for a test
 * that follows other work while, say, a batch waits. */
export function holding(...kinds:WorkKind[]):Scheduler {
  const fifo=new FifoScheduler();
  return {next:(pending,capacity,funded,perMemoir)=>fifo.next(pending.filter(w=>!kinds.includes(w.kind)),capacity,funded,perMemoir)};
}

/** Explicit fixture reads; never a production carrier. */
export function readSequentially(e:Engine,token:string,page:string) {
  prepare(e,token,page);return e.read(token,page);
}
export function reviewSequentially(e:Engine,token:string,version:'old'|'proposed',page:string,diff=false):ReturnType<Engine['reviewPage']> {
  let result=e.reviewPage(token,version,page,diff);
  if(result.status==='withheld'){
    for(const p of result.missing)reviewSequentially(e,token,version,p.id);
    result=e.reviewPage(token,version,page,diff);
  }
  return result;
}

/** A scripted actor choosing each prerequisite through the actual tool path. */
export async function scriptedRead(call:(name:string,args:any,key?:string)=>Promise<any>,args:any):Promise<any> {
  let output=await call('read',args),page=output.result??output;
  if(page.status==='withheld'&&!output.recovered){
    for(const missing of page.missing)await scriptedRead(call,{...args,...(output.memoir?{memoir:output.memoir}:{}),page:missing.id??missing.page,...(missing.memoir?{memoir:missing.memoir}:{})});
    output=await call('read',args);
  }
  return output;
}
/** A scripted editor's whole intake: list every page, open each message that
 * needs consideration and conclude each still owed a reply. */
export function takeIntake(e:Engine,token:string,text='Considered; no additional action is justified.') {
  const listed=[];let after:string|undefined;
  do{const page=e.editor.inbox(token,{after});listed.push(...page.messages);after=page.next??undefined;}while(after);
  for(const m of listed)if(m.line!==undefined){if(!m.opened)e.editor.read(token,m.id);if(m.replyRequired&&m.status==='pending')e.editor.conclude(token,m.id,text,crypto.randomUUID());}
  return listed;
}

/** A reading group as co-hosted bridges of earlier releases stored it. The
 * engine still reads these groups; nothing creates them any more. */
export function storedReadingGroup(e:Engine,tokens:string[]){
  const sessions=[...new Map(tokens.map(token=>{const s=e.session(token);return [s.id,s] as const;})).values()],group=id('reading');
  e.store.put(row('external-reading-group',group,e.store.localScope,{context:sessions[0].data.context,sessions:sessions.map(s=>s.id)},'host'));
  for(const s of sessions){s.data.readingGroup=group;e.store.put(s);}
  return group;
}

/** Seed an existing pre-automatic-sending setting for an upgrade fixture. */
export function oldSavingSetting(e:Engine,id:string,mode:'confirm'|'auto'='confirm',idleMinutes=30){
  const record=e.store.get(id)!;
  record.data.saving={mode,idleMinutes};
  e.store.put(record);
}
