import test from 'node:test';
import assert from 'node:assert/strict';
import {workerTools} from '../src/runner.ts';
import {longIds} from '../src/handles.ts';
import {stage,key,checks,reviewSequentially} from './snapshot-fixture.ts';

for(const receive of ['task_wait','task_inspect'] as const)test(`an editor receives the finished review through ${receive} after its earlier approval`,async()=>{
 const {f,w,r,v}=stage(0),{e}=f,admitted:string[]=[];
 try{
  // The fixture supplies native drafts, explicit edit preparation and a fresh
  // reviewer. Neither an absent stage packet nor unread pages may approve it.
  assert.throws(()=>e.reviewVerdict(v.token,r.token,true,checks,key()),{code:'stage_not_delivered'});
  const packet=e.reviewStage(v.token);
  assert.throws(()=>e.reviewVerdict(v.token,r.token,true,checks,key()),{code:'review_pages_unread'});
  for(const version of ['old','proposed'] as const)for(const page of packet[version]){
   assert.equal(reviewSequentially(e,v.token,version,page.id).status,'delivered');
  }
  e.reviewVerdict(v.token,r.token,true,checks,key());
  e.tasks.finish(v.token,'success','Checked the complete fictional stage and its retained observations.',key());

  const tools=workerTools(e,w.token,'editor',name=>{admitted.push(name);});
  const call=async(name:string,args:object={})=>{
   const tool=tools.find(t=>t.name===name);assert.ok(tool,name);
   const input=tool.prepareArguments?await tool.prepareArguments(args):args;
   const result=await tool.execute(key(),input as never);
   return longIds(e.store,JSON.parse(result.content.filter(c=>c.type==='text').map(c=>(c as {text:string}).text).join('\n')));
  };
  const approved=await call('task_wait',{task:v.task});
  assert.equal(approved.state,'approved');assert.equal(approved.outcome,'success');
  assert.equal(approved.reviewFeedback.commitEligible,true);
  assert.match(approved.afterPublication,/Once the reviewer ends.*task_wait/);
  assert.equal(approved.resultDelivery,undefined,'Approval has not ended the reviewer or created a terminal receipt.');
  assert.equal(e.store.list('child-result',{parent:w.task}).length,0);

  const published=await call('publication_commit',{token:r.token});
  assert.equal(published.status,'published');assert.equal(e.tasks.status(v.task).state,'finished');
  const remaining=published.closing.filter((step:{ids?:string[]})=>step.ids?.includes(v.task));
  assert.equal(remaining.length,1);assert.equal(remaining[0].operation,'task_wait');
  assert.match(remaining[0].step,/unread/,'The newly pending result must not be described as already delivered.');
  assert.match(remaining[0].step,/task_inspect/,'The immediate result-reading route remains equivalent.');
  assert.deepEqual((await call('editor_status')).pendingChildResults,[v.task]);
  const finish={outcome:'success',completion:'Published the organized fictional records and received the reviewer result.'};
  await assert.rejects(call('task_finish',finish),{code:'child_results_unread'});

  // Follow the returned route, or its documented immediate equivalent. Both
  // go through worker result admission, not a direct delivery-state mutation.
  const terminal=await call(receive,{task:remaining[0].ids[0]});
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
