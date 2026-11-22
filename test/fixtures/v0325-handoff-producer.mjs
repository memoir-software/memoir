/** Execute only against the immutable af668edc archive. All rows come from the
 * released Engine APIs: no candidate imports, direct writes or provider calls. */
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant]=process.argv.slice(1);
const emptyFirst=variant==='empty-first',reviewOnly=variant==='review-only',postReviewEdit=variant==='post-review-edit';
if(variant && !emptyFirst && !reviewOnly && !postReviewEdit)throw Error('Unknown producer variant.');
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const at='2026-10-31T12:00:00.000Z';let tick=0,sequence=0;
const e=new Engine(database,()=>new Date(Date.parse(at)+tick++*1000).toISOString()),teaching=loadSystem();
const key=()=>`fictional-handoff-${++sequence}`,calls=[];
function call(operation,action){const result=action();calls.push({operation,result});return result;}
function prepare(token,page){for(const required of e.preparationStatus(token,page))if(!required.delivered){
  const result=call('read',()=>e.read(token,required.id));if(result.status!=='delivered')throw Error(`Withheld ${required.id}`);
}}
const markdown=(title,body)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
try{
  e.installSystem(teaching);
  const memoir=call('found',()=>e.found('Fictional handoff Orchard','found-orchard'));
  const owner=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard owner',true));
  const member=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard member'));
  call('fund',()=>e.fund(memoir.memoir,2000,'orchard-fund'));
  const sibling=call('found',()=>e.found('Fictional unrelated pottery','found-pottery'));
  const siblingOwner=call('createAccount',()=>e.createAccount(sibling.memoir,'Fictional pottery owner',true));
  call('fund',()=>e.fund(sibling.memoir,23,'pottery-fund'));
  const siblingContext=call('contexts.open',()=>e.contexts.open(siblingOwner.token,'c-sibctx'));
  prepare(siblingContext.token,siblingContext.entry);prepare(siblingContext.token,sibling.index);
  const contextLabel='c-usedcx',outside=call('contexts.open',()=>e.contexts.open(member.token,contextLabel));
  prepare(outside.token,outside.entry);prepare(outside.token,memoir.index);
  call('unsent.source',()=>e.unsent.source(outside.token,memoir.memoir,{title:'Fictional Orchard delivery notice, October 31 2026',content:'Orchard deliveries stop at 16:00 on Fridays. Saturday deliveries are accepted until 12:00.'},key()));
  call('unsent.add',()=>e.unsent.add(outside.token,memoir.memoir,{kind:'memory',text:'Remember the Friday and Saturday Orchard delivery deadlines from the supplied notice.',pages:[memoir.index]},key()));
  const sent=call('unsent.send',()=>e.unsent.send(outside.token,memoir.memoir,key())),batch=sent.batches[0].batch;
  const launch=call('tasks.launchBatch',()=>e.tasks.launchBatch(batch,1000,key())),sessions=[],handoffs=[];
  function start(number){const worker=call('tasks.start',()=>e.tasks.start(launch.task,`fictional-handoff-run-${number}`,key()));sessions.push(worker);
    prepare(worker.token,worker.entry);for(const required of worker.required)prepare(worker.token,required);prepare(worker.token,memoir.index);
    call('batches.read',()=>e.batches.read(worker.token));return worker;
  }
  if(emptyFirst){const initial=start(0);handoffs.push(call('tasks.handoff',()=>e.tasks.handoff(initial.token,'The original assignment and batch are available, but no pages have been drafted. Continue by reading the source and beginning the delivery guidance.',key())));}
  const first=start(1),source=e.store.get(batch).data.sources[0];
  const body=`The fictional Orchard notice says deliveries stop at 16:00 on Fridays.[^1]\n\n[^1]: ${source}`;
  const child=call('draft',()=>e.draft(first.token,null,markdown('Delivery times',body),key())).page;
  call('draft',()=>e.draft(first.token,memoir.index,markdown('Index',`The fictional Orchard keeps its delivery arrangements here.\n\n[[${child}]] explains delivery times and their source.`),key()));
  call('tasks.scratchpad',()=>e.tasks.scratchpad(first.token,'The Friday deadline is drafted with source attribution. Add the supported Saturday deadline, then review both pages and confirm the batch item.',key()));
  handoffs.push(call('tasks.handoff',()=>e.tasks.handoff(first.token,'Continue the existing draft. The Saturday deadline from the supplied notice remains to integrate; nothing has been published or replied yet.',key())));
  const second=start(2);
  call('draftRead',()=>e.draftRead(second.token,memoir.index));call('draftRead',()=>e.draftRead(second.token,child));
  call('sourceRead',()=>e.sourceRead(second.token,source));
  const completeBody=`The fictional Orchard notice says deliveries stop at 16:00 on Fridays and Saturday deliveries are accepted until 12:00.[^1]\n\n[^1]: ${source}`;
  call('draft',()=>e.draft(second.token,child,markdown('Delivery times',completeBody),key()));
  const earlierReview=call('review',()=>e.review(second.token,'Preserve both Orchard deadlines','Both deadlines come from the supplied fictional notice. The original draft namespace continues across sessions.',[source],key()));
  if(postReviewEdit)call('draft',()=>e.draft(second.token,child,markdown('Delivery times',completeBody.replace('Fridays and Saturday','Fridays; Saturday')),key()));
  call('tasks.scratchpad',()=>e.tasks.scratchpad(second.token,'Both supported deadlines are drafted. A review was opened in session 2, but a fresh session must reread the candidate and source and create its own review before publication.',key()));
  handoffs.push(call('tasks.handoff',()=>e.tasks.handoff(second.token,'Reread the complete existing draft and source, create a fresh review, publish and confirm the item. The earlier session review grants no current preparation.',key())));
  const third=start(3);
  if(!reviewOnly){call('draftRead',()=>e.draftRead(third.token,memoir.index));call('draftRead',()=>e.draftRead(third.token,child));}
  call('sourceRead',()=>e.sourceRead(third.token,source));
  const review=call('review',()=>e.review(third.token,'Save Orchard delivery deadlines','Keep both supported deadlines and the source attribution, with ordinary navigation to delivery times.',[source],key()));
  const publication=call('publish',()=>e.publish(third.token,review.token,key()));
  call('batches.confirm',()=>e.batches.confirm(third.token,{item:1,result:'saved',pages:[child]},key()));
  call('tasks.scratchpad',()=>e.tasks.scratchpad(third.token,'Both delivery deadlines were published with their original source. The item is confirmed saved; finish the task with the actual result.',key()));
  call('tasks.finish',()=>e.tasks.finish(third.token,'success','Saved both Orchard delivery deadlines with their source. The existing draft continued across two handoffs; no unresolved reader concern was found in this fictional journey.',key()));
  if(e.store.get(launch.task).state!=='finished')throw Error('Task did not finish.');
  if(e.store.list('task').some(t=>!['finished','failed','stopped'].includes(t.state)))throw Error('Unfinished task remains.');
  if(e.store.list('message',{state:'pending'}).length)throw Error('Unexpected pending intake.');
  const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
  for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>
    Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?{$bytes:Buffer.from(value).toString('base64')}:value])));
  const payload={schema,tables};
  process.stdout.write(JSON.stringify({scenario:{at,emptyFirst,reviewOnly,postReviewEdit,memoir,owner,member,sibling,siblingOwner,siblingContext,contextLabel,outside,sent,batch,source,launch,sessions,handoffs,child,earlierReview,review,publication},
    teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:teaching.length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
