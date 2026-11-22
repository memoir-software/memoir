/** Execute against immutable af668edc only. Positive rows are produced through
 * released APIs, never source-state rewrites or candidate runtime imports. */
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant='already-saved']=process.argv.slice(1);
if(!['already-saved','not-saved','mixed-handoff','mixed-publication','published-unable','not-saved-success','public-scopes','ambiguous-confirmations','no-inspection','system-only-handoff'].includes(variant))throw Error('Unknown producer variant.');
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const at='2026-11-01T03:00:00.000Z';let tick=0,sequence=0;
const e=new Engine(database,()=>new Date(Date.parse(at)+tick++*1000).toISOString()),teaching=loadSystem();
const key=()=>`fictional-completion-${++sequence}`,calls=[],cycles=[];
function call(operation,action){const result=action();calls.push({operation,result});return result;}
function prepare(token,page){for(const required of e.preparationStatus(token,page))if(!required.delivered){
  const result=call('read',()=>e.read(token,required.id));if(result.status!=='delivered')throw Error(`Withheld ${required.id}`);
}}
const markdown=(title,body)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
try{
  e.installSystem(teaching);
  const memoir=call('found',()=>e.found('Fictional completion Orchard','found-orchard'));
  const owner=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard owner',true));
  const member=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard member'));
  call('fund',()=>e.fund(memoir.memoir,2000,'orchard-fund'));
  const sibling=call('found',()=>e.found('Fictional unrelated pottery','found-pottery'));
  const siblingOwner=call('createAccount',()=>e.createAccount(sibling.memoir,'Fictional pottery owner',true));
  call('fund',()=>e.fund(sibling.memoir,23,'pottery-fund'));
  const siblingContext=call('contexts.open',()=>e.contexts.open(siblingOwner.token,'c-sibctx'));
  prepare(siblingContext.token,siblingContext.entry);prepare(siblingContext.token,sibling.index);
  const contextLabel='c-compcx',outside=call('contexts.open',()=>e.contexts.open(member.token,contextLabel));
  prepare(outside.token,outside.entry);prepare(outside.token,memoir.index);
  function begin(items,notice){
    if(notice)call('unsent.source',()=>e.unsent.source(outside.token,memoir.memoir,{title:'Fictional Orchard delivery notice, November 1 2026',content:notice},key()));
    const itemNumbers=items.map(text=>call('unsent.add',()=>e.unsent.add(outside.token,memoir.memoir,{kind:'memory',text,pages:[memoir.index]},key())).item);
    const sent=call('unsent.send',()=>e.unsent.send(outside.token,memoir.memoir,key())),batch=sent.batches[0].batch;
    const launch=call('tasks.launchBatch',()=>e.tasks.launchBatch(batch,1000,key()));
    const cycle={itemNumbers,sent,batch,launch,sessions:[],handoffs:[],reviews:[],publications:[],confirmations:[],source:e.store.get(batch).data.sources[0]};cycles.push(cycle);return cycle;
  }
  function start(cycle,readBatch=true,readIndex=false,readTask=true){
    const worker=call('tasks.start',()=>e.tasks.start(cycle.launch.task,`fictional-completion-run-${cycles.length}-${cycle.sessions.length+1}`,key()));cycle.sessions.push(worker);
    prepare(worker.token,worker.entry);if(readTask)for(const required of worker.required)prepare(worker.token,required);
    if(readIndex)prepare(worker.token,memoir.index);if(readBatch)call('batches.read',()=>e.batches.read(worker.token));return worker;
  }
  function confirm(cycle,worker,input,receiptKey=key()){cycle.confirmations.push({session:worker.session,input,result:call('batches.confirm',()=>e.batches.confirm(worker.token,input,receiptKey))});}
  function handoff(cycle,worker,text){call('tasks.scratchpad',()=>e.tasks.scratchpad(worker.token,text,key()));cycle.handoffs.push(call('tasks.handoff',()=>e.tasks.handoff(worker.token,text,key())));}
  function finish(cycle,worker,outcome,text){cycle.outcome=outcome;cycle.completion=text;call('tasks.finish',()=>e.tasks.finish(worker.token,outcome,text,key()));}
  function publish(cycle,worker,summary,sources=[cycle.source]){
    const review=call('review',()=>e.review(worker.token,summary,'Keep the supplied fictional delivery knowledge with its source and accurate ordinary navigation.',sources,key()));cycle.reviews.push(review);
    cycle.publications.push(call('publish',()=>e.publish(worker.token,review.token,key())));
  }
  let child,secondChild;
  if(variant==='ambiguous-confirmations'){
    const seed=begin(['Remember the Friday and Saturday delivery deadlines.'],'Friday deliveries close at 16:00; Saturday deliveries close at 12:00.'),w=start(seed,true,true);
    call('sourceRead',()=>e.sourceRead(w.token,seed.source));
    child=call('draft',()=>e.draft(w.token,null,markdown('Friday deliveries',`The fictional Orchard notice says Friday deliveries close at 16:00.[^1]\n\n[^1]: ${seed.source}`),key())).page;
    secondChild=call('draft',()=>e.draft(w.token,null,markdown('Saturday deliveries',`The fictional Orchard notice says Saturday deliveries close at 12:00.[^1]\n\n[^1]: ${seed.source}`),key())).page;
    call('draft',()=>e.draft(w.token,memoir.index,markdown('Index',`The fictional Orchard keeps delivery arrangements here.\n\n[[${child}]] explains Friday deliveries.\n\n[[${secondChild}]] explains Saturday deliveries.`),key()));
    publish(seed,w,'Save delivery deadlines');confirm(seed,w,{item:seed.itemNumbers[0],result:'saved',pages:[child,secondChild]});finish(seed,w,'success','Saved the supported delivery deadlines. No reader-facing issue was found.');
    const c=begin(['Remember the delivery receiving location and late-Friday cutoff, retaining Saturday.'],'The Orchard receiving location is the east gate. Friday deliveries now close at 15:00; Saturday remains at 12:00.'),first=start(c,true,true);
    call('sourceRead',()=>e.sourceRead(first.token,c.source));
    call('draft',()=>e.draft(first.token,memoir.index,markdown('Index',`The fictional Orchard receives deliveries at the east gate, according to the latest notice.[^1]\n\n[[${child}]] explains Friday deliveries.\n\n[[${secondChild}]] explains Saturday deliveries.\n\n[^1]: ${c.source}`),key()));
    publish(c,first,'Save receiving location');handoff(c,first,'The index now records the receiving location. Check the three pages together, preserve the recorded confirmation, then finish the Friday detail.');
    const next=start(c,true,true);prepare(next.token,child);prepare(next.token,secondChild);call('sourceRead',()=>e.sourceRead(next.token,c.source));
    confirm(c,next,{item:c.itemNumbers[0],result:'saved',pages:[child,memoir.index,secondChild]},'z-earlier-confirmation');
    call('sourceRead',()=>e.sourceRead(next.token,seed.source));
    call('draft',()=>e.draft(next.token,child,markdown('Friday deliveries',`The latest fictional Orchard notice says Friday deliveries close at 15:00.[^2]\n\nThe earlier notice had set a 16:00 deadline, now superseded.[^1]\n\n[^1]: ${seed.source}\n[^2]: ${c.source}`),key()));
    publish(c,next,'Update Friday deadline',[c.source,seed.source]);
    confirm(c,next,{item:c.itemNumbers[0],result:'saved',pages:[memoir.index,child,secondChild]},'a-later-confirmation');
    finish(c,next,'success','The receiving location and revised Friday deadline are published; Saturday remains unchanged. This control preserves both recorded confirmation partitions and makes no claim that the earlier confirmation was a correct semantic judgment.');
  }else if(variant==='mixed-publication'){
    const seed=begin(['Remember Friday deliveries close at 16:00.'],'Orchard deliveries close at 16:00 on Fridays.'),worker=start(seed,true,true);
    call('sourceRead',()=>e.sourceRead(worker.token,seed.source));
    child=call('draft',()=>e.draft(worker.token,null,markdown('Delivery times',`The fictional Orchard notice says Friday deliveries close at 16:00.[^1]\n\n[^1]: ${seed.source}`),key())).page;
    call('draft',()=>e.draft(worker.token,memoir.index,markdown('Index',`The fictional Orchard keeps its delivery arrangements here.\n\n[[${child}]] explains delivery times and their source.`),key()));
    publish(seed,worker,'Save Friday deliveries');confirm(seed,worker,{item:seed.itemNumbers[0],result:'saved',pages:[child]});finish(seed,worker,'success','Saved the Friday deadline. No reader-facing issue was found.');
    const c=begin(['Remember Saturday delivery acceptance, together with Friday.','The Friday deadline is still 16:00.','Remember the unsupported proposed Sunday deadline.'],'Saturday deliveries are accepted until 12:00. No Sunday deadline is supplied.'),w=start(c,true,true);
    prepare(w.token,child);call('sourceRead',()=>e.sourceRead(w.token,c.source));
    call('draft',()=>e.draft(w.token,memoir.index,markdown('Index',`The fictional Orchard keeps its delivery arrangements here. Saturday deliveries are accepted until 12:00 according to the supplied notice.[^1]\n\n[[${child}]] explains Friday delivery times and their source.\n\n[^1]: ${c.source}`),key()));
    publish(c,w,'Add Saturday orientation');
    confirm(c,w,{item:c.itemNumbers[0],result:'saved',pages:[memoir.index,'[[delivery-times]]',child],reason:'  The current index and unchanged delivery page together hold the item.  '});
    confirm(c,w,{item:c.itemNumbers[1],result:'already_saved',pages:['delivery-times',child],unsupported:[]});
    confirm(c,w,{item:c.itemNumbers[2],result:'not_saved',pages:[child],reason:'No original supports a Sunday deadline.',unsupported:['Sunday closes at 17:00.']});
    finish(c,w,'partial','Saved the supported Saturday detail and retained Friday; Sunday remains unsupported. No independent reader-facing issue was found.');
    const later=begin(['The Friday deadline is still 16:00.']),laterWorker=start(later,true,false);
    confirm(later,laterWorker,{item:later.itemNumbers[0],result:'already_saved',pages:[child]});
    finish(later,laterWorker,'success','The Friday deadline remains represented by an earlier task. This producer control obtains no new target-page reading credit.');
  }else if(variant==='published-unable'){
    const c=begin(['Remember the supplied Friday delivery deadline.'],'Friday deliveries close at 16:00.'),w=start(c,true,true);
    call('sourceRead',()=>e.sourceRead(w.token,c.source));
    call('draft',()=>e.draft(w.token,memoir.index,markdown('Index',`The fictional Orchard notice says Friday deliveries close at 16:00.[^1]\n\n[^1]: ${c.source}`),key()));
    publish(c,w,'Save Friday deadline');confirm(c,w,{item:c.itemNumbers[0],result:'saved',pages:['[[index]]',memoir.index],reason:'   '});
    finish(c,w,'unable','The recorded task outcome is unable although the supported item was saved. This control preserves the producer’s independent outcome field, without certifying that judgment.');
  }else if(variant==='public-scopes'){
    const pages=['sys_index',e.store.get(memoir.guidance).data.index,e.store.get(memoir.writing).data.index];
    const c=begin(['The existing public guidance describes how the memoir is maintained.','A claimed public guidance promise lacks its original wording.']),w=start(c,true,false);
    confirm(c,w,{item:c.itemNumbers[0],result:'already_saved',pages:[...pages,pages[0]],reason:'  Existing public guidance is represented.  ',unsupported:['  no guaranteed completion date  ','no guaranteed completion date']});
    confirm(c,w,{item:c.itemNumbers[1],result:'not_saved',pages,reason:'No original establishes that promised completion date.'});
    finish(c,w,'partial','Public guidance remains unchanged; the claimed promise was not saved. This control preserves explicit public-scope references under the old producer.');
  }else{
    const mixed=variant==='mixed-handoff',already=variant==='already-saved'||variant==='no-inspection'||variant==='system-only-handoff'||mixed;
    const c=begin(mixed?['Remember that this memoir preserves knowledge for later use.','Remember the unsupported Sunday deadline.']:already?['Remember that this memoir preserves knowledge for later use.']:['Remember the unsupported Sunday deadline.']);
    if(variant==='system-only-handoff'){const initial=start(c,false,false,false);handoff(c,initial,'Only fixed system preparation is read. A successor must read the task guidance before handling the known item; no publication or confirmation has occurred.');}
    let w=start(c,variant!=='no-inspection',false);
    if(already)confirm(c,w,{item:c.itemNumbers[0],result:'already_saved',pages:['[[index]]',memoir.index],reason:'  Already represented by the founded index.  '});
    if(mixed){handoff(c,w,'Item one is already represented. Investigate the unsupported Sunday claim and preserve each recorded result.');w=start(c,true,false);}
    if(!already||mixed)confirm(c,w,{item:c.itemNumbers.at(-1),result:'not_saved',...(mixed?{pages:['index',memoir.index]}:{}),reason:'The submitted claim lacks its original source.',unsupported:['Sunday closes at 17:00.']});
    if(mixed){
      handoff(c,w,'Both items have confirmations. No page edits are needed. Reconfirm the unchanged item and finish with a truthful partial result.');w=start(c,false,false);
      confirm(c,w,{item:c.itemNumbers[0],result:'already_saved',pages:['[[index]]',memoir.index],reason:'  Already represented by the founded index.  '});
      confirm(c,w,{item:c.itemNumbers[0],result:'already_saved',pages:[memoir.index],unsupported:[],reason:'The prior confirmation remains the conclusion.'});
    }
    if(variant==='system-only-handoff'){handoff(c,w,'The item is confirmed already saved. A fresh context should read fixed and task preparation and finish without another confirmation or batch inspection.');w=start(c,false,false);}
    const outcome=mixed?'partial':variant==='not-saved'?'unable':'success';
    finish(c,w,outcome,mixed?'The existing item needs no edit and the Sunday claim remains unsupported. No independent reader-facing issue was found.':already?'The item is already represented; no publication was needed. No independent reader-facing issue was found.':variant==='not-saved-success'?'The assigned handling is complete: the unsupported claim was not saved. The producer permits success independently of this item result.':'Unable to save the unsupported claim; no original source was supplied.');
  }
  if(e.store.list('task').some(t=>!['finished','failed','stopped'].includes(t.state)))throw Error('Unfinished task remains.');
  if(e.store.list('message',{state:'pending'}).length)throw Error('Unexpected pending intake.');
  const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
  for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?{$bytes:Buffer.from(value).toString('base64')}:value])));
  const payload={schema,tables};
  process.stdout.write(JSON.stringify({scenario:{at,variant,memoir,owner,member,sibling,siblingOwner,siblingContext,contextLabel,outside,child,secondChild,cycles},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:teaching.length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
