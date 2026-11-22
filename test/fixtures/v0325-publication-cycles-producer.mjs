/** Execute only against the immutable af668edc archive. Every positive row is
 * produced by released Engine APIs, with no candidate imports or provider calls. */
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant='same-page']=process.argv.slice(1);
if(!['same-page','changed-set','empty-first','closure-only','reconfirmation','closure-no-reread'].includes(variant))throw Error('Unknown producer variant.');
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const at='2026-11-01T02:00:00.000Z';let tick=0,sequence=0;
const e=new Engine(database,()=>new Date(Date.parse(at)+tick++*1000).toISOString()),teaching=loadSystem();
const key=()=>`fictional-cycle-${++sequence}`,calls=[];
function call(operation,action){const result=action();calls.push({operation,result});return result;}
function prepare(token,page){for(const required of e.preparationStatus(token,page))if(!required.delivered){
  const result=call('read',()=>e.read(token,required.id));if(result.status!=='delivered')throw Error(`Withheld ${required.id}`);
}}
const markdown=(title,body)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
try{
  e.installSystem(teaching);
  const memoir=call('found',()=>e.found('Fictional publication Orchard','found-orchard'));
  const owner=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard owner',true));
  const member=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard member'));
  call('fund',()=>e.fund(memoir.memoir,2000,'orchard-fund'));
  const sibling=call('found',()=>e.found('Fictional unrelated pottery','found-pottery'));
  const siblingOwner=call('createAccount',()=>e.createAccount(sibling.memoir,'Fictional pottery owner',true));
  call('fund',()=>e.fund(sibling.memoir,23,'pottery-fund'));
  const siblingContext=call('contexts.open',()=>e.contexts.open(siblingOwner.token,'c-sibctx'));
  prepare(siblingContext.token,siblingContext.entry);prepare(siblingContext.token,sibling.index);
  const contextLabel='c-cyclec',outside=call('contexts.open',()=>e.contexts.open(member.token,contextLabel));
  prepare(outside.token,outside.entry);prepare(outside.token,memoir.index);
  call('unsent.source',()=>e.unsent.source(outside.token,memoir.memoir,{title:'Fictional Orchard delivery notice, November 1 2026',content:'Orchard deliveries stop at 16:00 on Fridays. Saturday deliveries are accepted until 12:00.'},key()));
  call('unsent.add',()=>e.unsent.add(outside.token,memoir.memoir,{kind:'memory',text:'Remember the Friday Orchard delivery deadline from the supplied notice.',pages:[memoir.index]},key()));
  call('unsent.add',()=>e.unsent.add(outside.token,memoir.memoir,{kind:'memory',text:'Remember the Saturday Orchard delivery deadline from the supplied notice.',pages:[memoir.index]},key()));
  const sent=call('unsent.send',()=>e.unsent.send(outside.token,memoir.memoir,key())),batch=sent.batches[0].batch;
  const launch=call('tasks.launchBatch',()=>e.tasks.launchBatch(batch,1000,key())),sessions=[],handoffs=[],publications=[],reviews=[];
  function start(){const worker=call('tasks.start',()=>e.tasks.start(launch.task,`fictional-cycle-run-${sessions.length+1}`,key()));sessions.push(worker);
    prepare(worker.token,worker.entry);for(const required of worker.required)prepare(worker.token,required);prepare(worker.token,memoir.index);
    if(variant!=='closure-no-reread'||sessions.length===1)call('batches.read',()=>e.batches.read(worker.token));return worker;
  }
  function handoff(worker,text){handoffs.push(call('tasks.handoff',()=>e.tasks.handoff(worker.token,text,key())));}
  if(variant==='empty-first'){
    const initial=start();handoff(initial,'Read the supplied delivery notice and save Friday and Saturday guidance. No pages are drafted yet.');
  }
  const first=start(),source=e.store.get(batch).data.sources[0];
  call('sourceRead',()=>e.sourceRead(first.token,source));
  const child=call('draft',()=>e.draft(first.token,null,markdown('Delivery times',`The fictional Orchard notice says deliveries stop at 16:00 on Fridays.[^1]\n\n[^1]: ${source}`),key())).page;
  call('draft',()=>e.draft(first.token,memoir.index,markdown('Index',`The fictional Orchard keeps its delivery arrangements here.\n\n[[${child}]] explains delivery times and their source.`),key()));
  call('tasks.scratchpad',()=>e.tasks.scratchpad(first.token,'The Friday deadline is ready to publish. Saturday is a separate remaining item; preserve the Friday source while adding Saturday.',key()));
  const firstReview=call('review',()=>e.review(first.token,'Save Friday delivery deadline','Preserve the supported Friday deadline with its source and useful navigation.',[source],key()));reviews.push(firstReview);
  const firstPublication=call('publish',()=>e.publish(first.token,firstReview.token,key()));publications.push(firstPublication);
  call('batches.confirm',()=>e.batches.confirm(first.token,{item:1,result:'saved',pages:[child]},key()));
  handoff(first,'Friday is published and item 1 is confirmed. Save the Saturday deadline for item 2 through a fresh writing session; do not replay the earlier publication.');
  const second=start();prepare(second.token,child);call('sourceRead',()=>e.sourceRead(second.token,source));
  let secondChild;
  if(variant==='changed-set'){
    secondChild=call('draft',()=>e.draft(second.token,null,markdown('Saturday deliveries',`The fictional Orchard notice says Saturday deliveries are accepted until 12:00.[^1]\n\n[^1]: ${source}`),key())).page;
    call('draft',()=>e.draft(second.token,memoir.index,markdown('Index',`The fictional Orchard keeps its delivery arrangements here.\n\n[[${child}]] explains Friday delivery times and their source.\n\n[[${secondChild}]] explains Saturday delivery times from the same notice.`),key()));
  }else{
    call('draft',()=>e.draft(second.token,child,markdown('Delivery times',`The fictional Orchard notice says deliveries stop at 16:00 on Fridays and Saturday deliveries are accepted until 12:00.[^1]\n\n[^1]: ${source}`),key()));
  }
  const earlierReview=call('review',()=>e.review(second.token,'Review Saturday addition','Keep the published Friday deadline and add the supplied Saturday deadline. The task already published once.',[source],key()));reviews.push(earlierReview);
  call('tasks.scratchpad',()=>e.tasks.scratchpad(second.token,'Friday remains published and confirmed. The Saturday addition is drafted and reviewed, but not yet published. A successor must obtain its own source and review preparation.',key()));
  handoff(second,'Continue the current Saturday drafts. The earlier published Friday work is complete. Read the source and candidate in your own context, review, publish and confirm item 2.');
  const third=start();prepare(third.token,child);call('sourceRead',()=>e.sourceRead(third.token,source));
  if(variant==='changed-set'){call('draftRead',()=>e.draftRead(third.token,memoir.index));call('draftRead',()=>e.draftRead(third.token,secondChild));}
  else call('draftRead',()=>e.draftRead(third.token,child));
  const review=call('review',()=>e.review(third.token,'Save Saturday delivery deadline','Both deadlines remain source supported. Publish only the still-active drafts, retaining the earlier publication as exact history.',[source],key()));reviews.push(review);
  const publication=call('publish',()=>e.publish(third.token,review.token,key()));publications.push(publication);
  let terminal=third;
  if(variant==='closure-only'||variant==='closure-no-reread'){
    handoff(third,'Both deadlines are published. No writing remains. Confirm item 2 from this task’s existing publication and finish with one accurate reply.');
    terminal=start();if(variant!=='closure-no-reread')prepare(terminal.token,child);
  }
  call('batches.confirm',()=>e.batches.confirm(terminal.token,{item:2,result:'saved',pages:[secondChild??child]},key()));
  if(variant==='reconfirmation')call('batches.confirm',()=>e.batches.confirm(terminal.token,{item:1,result:'saved',pages:[child]},key()));
  call('tasks.scratchpad',()=>e.tasks.scratchpad(terminal.token,'Friday and Saturday are published and both items are confirmed saved. Finish the task with one accurate reply.',key()));
  call('tasks.finish',()=>e.tasks.finish(terminal.token,'success','Saved Friday and Saturday Orchard delivery deadlines with their source through two publications in the same continuing task.',key()));
  if(e.store.get(launch.task).state!=='finished')throw Error('Task did not finish.');
  if(e.store.list('task').some(t=>!['finished','failed','stopped'].includes(t.state)))throw Error('Unfinished task remains.');
  if(e.store.list('message',{state:'pending'}).length)throw Error('Unexpected pending intake.');
  const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
  for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>
    Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?{$bytes:Buffer.from(value).toString('base64')}:value])));
  const payload={schema,tables};
  process.stdout.write(JSON.stringify({scenario:{at,variant,memoir,owner,member,sibling,siblingOwner,siblingContext,contextLabel,outside,sent,batch,source,launch,sessions,handoffs,child,secondChild,reviews,publications,earlierReview,review,publication,firstReview,firstPublication},
    teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:teaching.length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
