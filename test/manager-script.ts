/** Scripted editor calls shared by the fictional manager situations. */
import assert from 'node:assert/strict';
import {capsizeDecision,capsizeSource} from '../tools/manager-cycles.ts';
import type {Engine} from '../src/engine/core.ts';
import type {Step} from './e2e-fixture.ts';

export type Action={name:string;arguments:Record<string,unknown>;expectError?:string};
export type Story<T=void>=Generator<Action,T,any>;
export const action=(name:string,args:Record<string,unknown>={}):Action=>({name,arguments:args});

export function steps(story:Story):Step[]{
  return Array.from({length:250},()=>({last})=>story.next(last).value as Action|undefined);
}

export function* readPage(page:string,version?:'old'|'proposed'):Story<any>{
  const open=action(version?'review_page':'read',{page,...(version?{version}:{})});
  let result=yield open;
  if(result.status==='withheld'){
    for(const missing of result.missing)yield* readPage(missing.page??missing.id,version);
    result=yield open;
  }
  assert.ok(['delivered','already_delivered'].includes(result.status),JSON.stringify(result));
  return result;
}

export function* assignedWork(e:Engine,task:string):Story<{work:any;memory:{memoir:string;index:string};reports:any[];messages:any[]}>{
  const memory=e.editor.opening(task).editorMemory;
  yield* readPage(e.store.unit!.ordinary.root);
  yield* readPage(memory.index);
  const {work}=yield action('editor_attention');
  const reports:any[]=[],messages:any[]=[];
  if(work.page)yield* readPage(work.page);
  for(const issue of work.issues??[]){
    const result=yield action('curation_issue_read',{issue,limit:16000});
    assert.equal(result.complete,true);
    const packet=JSON.parse(result.text);
    assert.equal(packet.issue,issue);
    assert.equal(packet.items.length,1);
    assert.equal(packet.report,undefined);
    assert.ok(packet.observation);
    assert.equal(packet.publishedResult.items.find((item:any)=>item.item===packet.items[0]).result,'unchanged');
    reports.push(packet);
  }
  let after:string|undefined;
  do{
    const inbox=yield action('editor_inbox',after?{after}:{});
    for(const entry of inbox.messages){
      const message=yield action('editor_message_read',{message:entry.id});
      messages.push(message);
      if(message.replyRequired)yield action('editor_conclude',{message:entry.id,text:'Considered the assigned notice.'});
    }
    after=inbox.next;
  }while(after);
  return {work,memory,reports,messages};
}

export function* saveMemory({memoir,index}:{memoir:string;index:string},text:string,source?:{title:string;excerpt:string}):Story{
  // The private item names the original it was given, else rests on the editor's own account.
  const sources=source?[(yield action('source',{memoir,...source})).source]:'own account';
  yield action('contribute',{memoir,text,sources});
  const sent=yield action('send',{memoir});
  assert.equal(sent.batches.length,1);
  const reply=yield action('wait',{batch:sent.batches[0].batch});
  assert.equal(reply.progress,'completed');
  assert.match(reply.reply,/Item 1: saved/);
  yield* readPage(index);
}

export function* saveCareMemory(memory:{memoir:string;index:string},text:string,messages:any[]):Story{
  if(!messages.length){yield* saveMemory(memory,text);return;}
  const excerpt=messages[0].information;
  assert.equal(excerpt,capsizeSource.content);
  yield* saveMemory(memory,`${text} ${capsizeDecision}`,{title:capsizeSource.title,excerpt});
}

/** Read both frozen versions and all retained evidence before the scripted verdict. */
export function* reviewCandidate(findings:Record<string,string>):Story{
  const packet=yield action('review_stage');
  for(const source of packet.sources??[])yield action('source_read',{source:source.id});
  for(const version of ['old','proposed'] as const){
    for(const page of packet[version])yield* readPage(page.page,version);
  }
  yield action('review_verdict',{review:packet.review,approved:true,findings});
  yield action('task_finish',{outcome:'success',completion:'Compared the candidate and its retained evidence.'});
}

export function* publishCandidate(summary:string,explanation:string,sources:string[]):Story{
  const review=yield action('publication_review',{summary,explanation,sources});
  let overview=review;
  if(review.inspectionRequired){
    let next=review.next,text='';
    while(next){const part=yield action(next.operation,next.arguments);text+=part.text;next=part.next;}
    overview=JSON.parse(text);
  }
  for(const page of overview.candidate.filter((p:any)=>p.inspectionRequired)){
    let next={operation:'publication_review_part',arguments:{token:review.token,page:page.openAs??page.page}};
    while(next){const part=yield action(next.operation,next.arguments);assert.equal(part.format,'Markdown');next=part.next;}
  }
  assert.equal(review.reviewers.length,1);
  const decision=yield action('task_wait',{task:review.reviewers[0]});
  assert.equal(decision.state,'approved');
  assert.equal(decision.reviewFeedback.commitEligible,true);
  const publication=yield action('publication_commit',{token:review.token});
  assert.equal(publication.status,'published');
  const complete=publication.reviewerResult;
  assert.equal(complete.task,review.reviewers[0]);assert.equal(complete.state,'finished');
  assert.equal(complete.resultDelivery.status,'delivered');
}
