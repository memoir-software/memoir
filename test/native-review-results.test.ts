import test from 'node:test';
import assert from 'node:assert/strict';
import {workerTools} from '../src/runner.ts';
import {longIds} from '../src/handles.ts';
import {MemoirError} from '../src/store.ts';
import {stage,key,checks,reviewSequentially,start,followReads,prepareDrafts} from './snapshot-fixture.ts';

type Fixture=ReturnType<typeof stage>;
const finish={outcome:'success',completion:'Published the organized fictional records and received the reviewer result.'};

function approve({v,r,f:{e}}:Fixture){
 // Neither an absent stage packet nor unread pages may approve it.
 assert.throws(()=>e.reviewVerdict(v.token,r.token,true,checks,key()),{code:'stage_not_delivered'});
 const packet=e.reviewStage(v.token);
 assert.throws(()=>e.reviewVerdict(v.token,r.token,true,checks,key()),{code:'review_pages_unread'});
 for(const version of ['old','proposed'] as const)for(const page of packet[version]){
  assert.equal(reviewSequentially(e,v.token,version,page.id).status,'delivered');
 }
 // Exercise out-of-line text in both the verdict and the retained delivery.
 e.reviewVerdict(v.token,r.token,true,{...checks,original:checks.original.repeat(16)},key());
 e.tasks.finish(v.token,'success','Checked the complete fictional stage and its retained observations.',key());
}

function editor({f:{e},w}:Fixture,admit:(name:string)=>void=()=>{},token=w.token){
 const tools=workerTools(e,token,'editor',admit);
 return async(name:string,args:object={},operation=key())=>{
  const tool=tools.find(t=>t.name===name);assert.ok(tool,name);
  const input=tool.prepareArguments?await tool.prepareArguments(args):args;
  const result=await tool.execute(operation,input as never);
  return longIds(e.store,JSON.parse(result.content.filter(c=>c.type==='text').map(c=>(c as {text:string}).text).join('\n')));
 };
}

for(const receive of ['task_wait','task_inspect'] as const)test(`publication delivers the unchanged approval seen through ${receive} and the full result stays available`,async()=>{
 const f=stage(0),{w,r,v,f:{e}}=f,admitted:string[]=[];
 try{
  approve(f);
  const call=editor(f,name=>admitted.push(name));
  const approved=await call(receive,{task:v.task});
  assert.equal(approved.state,'approved');assert.equal(approved.outcome,'success');
  assert.equal(approved.reviewFeedback.commitEligible,true);
  assert.match(approved.afterPublication,/reviewerResult.*publication_commit.*task_wait/);
  assert.equal(approved.resultDelivery,undefined,'Approval has not ended the reviewer or created a terminal receipt.');
  assert.equal(e.store.list('child-result',{parent:w.task}).length,0);
  const op=key(),args={token:r.token};
  const blocked=editor(f,name=>{if(name==='publication_commit')throw new MemoirError('context_delivery_full','Withhold commit.');});
  await assert.rejects(blocked('publication_commit',args,op),{code:'context_delivery_full'});
  assert.equal(e.tasks.status(v.task).state,'approved');assert.equal(e.store.get(r.token)!.state,'active');
  assert.equal(e.store.list('child-result',{parent:w.task}).length,0);
  assert.equal(e.store.list('publication',{parent:w.task}).length,0);

  const published=await call('publication_commit',args,op);
  assert.equal(published.status,'published');assert.equal(e.tasks.status(v.task).state,'finished');
  assert.deepEqual(published.reviewerResult,{task:v.task,state:'finished',outcome:'success',unchanged:true,resultDelivery:{status:'delivered',recipientTask:w.task}});
  assert.ok(!published.closing.some((step:{ids?:string[]})=>step.ids?.includes(v.task)));
  assert.deepEqual((await call('editor_status')).pendingChildResults,[]);
  assert.deepEqual(await call('publication_commit',args,op),published);
  assert.equal(e.store.list('publication',{parent:w.task}).length,1);
  assert.equal(e.store.list('child-result',{parent:w.task,state:'delivered'}).length,1);
  assert.equal(e.store.get(published.publication)!.data.reviewerResult,undefined,'Private delivery stays out of public evidence.');

  // A deliberate second inspection still gets the complete result and receipt.
  const terminal=await call(receive,{task:v.task});
  assert.equal(terminal.state,'finished');
  assert.deepEqual(terminal.resultDelivery,{status:'delivered',recipientTask:w.task});
  const {state:_approvedState,afterPublication:_later,...approvalBody}=approved;
  const {state:_terminalState,resultDelivery:_receipt,...terminalBody}=terminal;
  assert.deepEqual(terminalBody,approvalBody,'Only lifecycle state and terminal delivery changed in this unchanged successful review.');
  const status=await call('editor_status');assert.deepEqual(status.pendingChildResults,[]);
  assert.ok(!status.closing.some((step:{ids?:string[]})=>step.ids?.includes(v.task)));
  const ended=await call('task_finish',finish);assert.equal(ended.status,'finished');
  assert.ok(admitted.includes(receive));
  if(receive==='task_wait')assert.ok(!admitted.includes('task_inspect'),'Terminal wait needs no additional inspection.');
 }finally{e.close();}
});

for(const reason of ['unseen','withheld','handoff','carried','rechecked'] as const)test(`the full result remains due without an exact approval in this session (${reason})`,async()=>{
 const f=stage(0),{w,r,v,f:{e}}=f;
 try{
  approve(f);
  let call=editor(f),token=r.token;
  if(reason==='withheld'){
   const blocked=editor(f,()=>{throw new MemoirError('delivery_too_large','Withhold approval.');});
   await assert.rejects(blocked('task_wait',{task:v.task}),{code:'delivery_too_large'});
  }else if(reason!=='unseen'){
   assert.equal((await call('task_wait',{task:v.task})).state,'approved');
   if(reason==='handoff'){
    e.tasks.handoff(w.token,'Continue this exact stage in a fresh context.',key());
    const next=start(e,w.task);call=editor(f,undefined,next.token);
    let part=e.publicationReviewPart(next.token,token);
    while(part.next)part=e.publicationReviewPart(next.token,token,part.next.arguments.offset,8000,part.version);
    prepareDrafts(e,next.token);
   }else{
    const next=e.review(w.token,reason==='carried'?'Organize records':'Regroup records','Preserve observations under useful group introductions.',[],key());
    token=next.token;assert.deepEqual(next.reviewers,[v.task]);
    if(reason==='carried')assert.equal(next.approvalCarried!.review,r.token);
    else{
     assert.equal(e.tasks.status(v.task).state,'running');
     await assert.rejects(call('publication_commit',{token}),{code:'independent_review_required'});
     followReads(e,v.token);
     e.reviewVerdict(v.token,token,true,checks,key());
     e.tasks.finish(v.token,'success','Checked the revised summary and changed findings.',key());
    }
   }
  }
  const published=await call('publication_commit',{token});
  assert.equal(published.status,'published');assert.equal(published.reviewerResult,null);
  const remaining=published.closing.filter((step:{ids?:string[]})=>step.ids?.includes(v.task));
  assert.equal(remaining.length,1);assert.equal(remaining[0].operation,'task_wait');
  assert.match(remaining[0].step,/unread/);assert.match(remaining[0].step,/task_inspect/);
  assert.deepEqual((await call('editor_status')).pendingChildResults,[v.task]);
  await assert.rejects(call('task_finish',finish),{code:'child_results_unread'});
  const terminal=await call(reason==='unseen'?'task_inspect':'task_wait',{task:remaining[0].ids[0]});
  assert.equal(terminal.state,'finished');assert.equal(terminal.reviewFeedback.review,token);
  assert.equal(terminal.reviewFeedback.findings.original,reason==='rechecked'?checks.original:checks.original.repeat(16));
  assert.deepEqual(terminal.resultDelivery,{status:'delivered',recipientTask:w.task});
  assert.deepEqual((await call('editor_status')).pendingChildResults,[]);
  assert.equal((await call('task_finish',finish)).status,'finished');
 }finally{e.close();}
});

test('publishing a replacement confirms only its own review and leaves the earlier result pending',async()=>{
 const f=stage(0),{w,v,f:{e,m}}=f;
 try{
  approve(f);
  const call=editor(f);
  assert.equal((await call('task_inspect',{task:v.task})).state,'approved');
  const before=e.draftRead(w.token,m.index);
  assert.equal(before.status,'delivered');
  e.prepareEdit(w.token,m.index);
  e.draft(w.token,m.index,before.markdown+'\n\nThe numbers preserve the order of the workshop observations.',key());
  const next=e.review(w.token,'Regroup records','Preserve observations as numbered workshop groups.',[],key());
  const other=start(e,next.reviewers![0]);assert.notEqual(other.task,v.task);
  followReads(e,other.token);
  e.reviewVerdict(other.token,next.token,true,checks,key());
  e.tasks.finish(other.token,'success','Verified the replacement stage.',key());
  assert.equal((await call('task_inspect',{task:other.task,full:true})).state,'approved');
  const pub=await call('publication_commit',{token:next.token});
  assert.equal(pub.reviewerResult.task,other.task);
  assert.deepEqual((await call('editor_status')).pendingChildResults,[v.task]);
  await assert.rejects(call('task_finish',finish),{code:'child_results_unread'});
  assert.equal((await call('task_wait',{task:v.task})).resultDelivery.status,'delivered');
  assert.equal((await call('task_finish',finish)).status,'finished');
 }finally{e.close();}
});

test('abandoning an approved stage leaves its result unread even when the editor saw approval',async()=>{
 const f=stage(0),{v,f:{e}}=f;
 try{
  approve(f);
  const call=editor(f);
  assert.equal((await call('task_wait',{task:v.task})).state,'approved');
  assert.equal((await call('reorganization_abandon',{reason:'The proposed arrangement needs more work.'})).publishedPagesUnchanged,true);
  assert.deepEqual((await call('editor_status')).pendingChildResults,[v.task]);
  const partial={outcome:'partial',completion:'Withdrew the draft. The index still needs a shorter introduction.'};
  assert.equal((await call('read',{page:'index'})).status,'delivered');
  await assert.rejects(call('task_finish',partial),{code:'child_results_unread'});
  assert.equal((await call('task_inspect',{task:v.task})).state,'finished');
  assert.equal((await call('task_finish',partial)).status,'finished');
 }finally{e.close();}
});
