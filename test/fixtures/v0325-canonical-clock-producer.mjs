/** Run only in an immutable af668edc archive. Every row is created by the
 * released Engine: no fixture row writes, candidate imports or provider calls. */
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database]=process.argv.slice(1);
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const at='2026-10-31T12:00:00.000Z';
let tick=0;
const e=new Engine(database,()=>new Date(Date.parse(at)+tick++*1000).toISOString()),teaching=loadSystem();
let sequence=0;
const key=()=>`fictional-canonical-${++sequence}`;
const calls=[];
function call(operation,action){const result=action();calls.push({operation,result});return result;}
function prepare(token,page){
  for(const required of e.preparationStatus(token,page))if(!required.delivered){
    const result=call('read',()=>e.read(token,required.id));
    if(result.status!=='delivered')throw Error(`Withheld ${required.id}`);
  }
}
const markdown=(title,body)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
try {
  e.installSystem(teaching);
  const memoir=call('found',()=>e.found('Fictional v0.3.25 orchard','found-orchard'));
  const owner=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard owner',true));
  const member=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard member'));
  const revoked=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional former participant'));
  call('fund',()=>e.fund(memoir.memoir,2000,'orchard-fund'));
  const oldMemberContext=call('contexts.open',()=>e.contexts.open(member.token,'c-oldctx'));
  prepare(oldMemberContext.token,oldMemberContext.entry);
  const replacement=call('replaceCredentialSecret',()=>e.replaceCredentialSecret(member.account,null));
  call('revokeCredential',()=>e.revokeCredential(revoked.account));
  const sibling=call('found',()=>e.found('Fictional unrelated pottery','found-pottery'));
  const siblingOwner=call('createAccount',()=>e.createAccount(sibling.memoir,'Fictional pottery owner',true));
  call('fund',()=>e.fund(sibling.memoir,23,'sibling-fund'));
  const siblingContext=call('contexts.open',()=>e.contexts.open(siblingOwner.token,'c-sibctx'));
  prepare(siblingContext.token,siblingContext.entry);prepare(siblingContext.token,sibling.index);
  const contextLabel='c-usedcx';
  const outside=call('contexts.open',()=>e.contexts.open(replacement.token,contextLabel));
  prepare(outside.token,outside.entry);prepare(outside.token,memoir.index);
  let parent,child;
  function cycle(number,content,text,body,previousSource){
    const submittedSource=call('unsent.source',()=>e.unsent.source(outside.token,memoir.memoir,
      {title:`Fictional Orchard instructions, October 31 2026, notice ${number}`,content},key()));
    const item=call('unsent.add',()=>e.unsent.add(outside.token,memoir.memoir,
      {kind:'memory',text,pages:[memoir.index]},key()));
    const sent=call('unsent.send',()=>e.unsent.send(outside.token,memoir.memoir,key()));
    const batch=sent.batches[0].batch;
    const launch=call('tasks.launchBatch',()=>e.tasks.launchBatch(batch,1000,key()));
    const worker=call('tasks.start',()=>e.tasks.start(launch.task,`fictional-worker-run-${number}`,key()));
    prepare(worker.token,worker.entry);
    for(const required of worker.required)prepare(worker.token,required);
    prepare(worker.token,memoir.index);
    call('batches.read',()=>e.batches.read(worker.token));
    const source=e.store.get(batch).data.sources[0],sources=[source];
    if(previousSource){call('sourceRead',()=>e.sourceRead(worker.token,previousSource));sources.push(previousSource);}
    const finalBody=body(source,previousSource);
    if(number===1){
      child=call('draft',()=>e.draft(worker.token,null,markdown('Delivery times',finalBody),key())).page;
      parent=call('draft',()=>e.draft(worker.token,null,markdown('Orchard operations',`Orchard operations keeps the fictional site's working arrangements.\n\n[[${child}]] gives delivery times and their supplied sources.`),key())).page;
      call('draft',()=>e.draft(worker.token,memoir.index,markdown('Index',`The fictional Orchard keeps its operational guidance here.\n\n[[${parent}]] explains the site's operations.`),key()));
    }else{
      prepare(worker.token,parent);prepare(worker.token,child);
      call('draft',()=>e.draft(worker.token,child,markdown('Delivery times',finalBody),key()));
      const oldParent=e.store.get(parent).data;
      call('draft',()=>e.draft(worker.token,parent,markdown(oldParent.title,oldParent.body),key()));
    }
    // Ordinary re-review leaves the earlier review row active but unusable:
    // its candidate becomes stale and its owning session eventually ends.
    // Preserve that actual state; never manufacture a superseded state.
    let earlierReview;
    if(number===1){
      earlierReview=call('review',()=>e.review(worker.token,'First wording of the Orchard deadline',
        'Review the supplied fictional instructions before refining wording.',sources,key()));
      call('draftRead',()=>e.draftRead(worker.token,child));
      call('draft',()=>e.draft(worker.token,child,markdown('Delivery times',finalBody.replace('The Orchard instructions say','The fictional Orchard notice says')),key()));
    }
    const review=call('review',()=>e.review(worker.token,`Save Orchard delivery notice ${number}`,
      'Preserve the supplied fictional instructions with their attribution and earlier supported knowledge.',sources,key()));
    const publication=call('publish',()=>e.publish(worker.token,review.token,key()));
    call('batches.confirm',()=>e.batches.confirm(worker.token,{item:number,result:'saved',pages:[child]},key()));
    call('tasks.finish',()=>e.tasks.finish(worker.token,'success',`Saved Orchard delivery notice ${number} with its source.`,key()));
    prepare(outside.token,memoir.index);
    if(e.store.get(launch.task).state!=='finished')throw Error('Worker did not drain.');
    return {submittedSource,item,sent,batch,launch,worker,source,earlierReview,review,publication};
  }
  const first=cycle(1,'Orchard deliveries stop at 16:00 on Fridays.',
    'Remember that Orchard deliveries stop at 16:00 on Fridays, according to the supplied instructions.',
    source=>`The Orchard instructions say deliveries stop at 16:00 on Fridays.[^1]\n\n[^1]: ${source}`);
  const second=cycle(2,'Orchard accepts Saturday deliveries until 12:00.',
    'Also remember that Orchard accepts Saturday deliveries until 12:00, according to the second notice.',
    (source,previous)=>`The fictional Orchard notice says deliveries stop at 16:00 on Fridays.[^1]\n\nThe second notice permits Saturday deliveries until 12:00.[^2]\n\n[^1]: ${previous}\n[^2]: ${source}`,first.source);
  if(e.store.list('task').some(t=>!['finished','failed','stopped'].includes(t.state)))throw Error('Unfinished task remains.');
  if(e.store.list('message',{state:'pending'}).length)throw Error('Unexpected pending manager/account intake.');
  const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
  for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>
    Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?{$bytes:Buffer.from(value).toString('base64')}:value])));
  const payload={schema,tables};
  process.stdout.write(JSON.stringify({scenario:{at,memoir,owner,member,revoked,replacement,oldMemberContext,
    sibling,siblingOwner,siblingContext,contextLabel,outside,parent,child,...first,cycles:[first,second]},
    teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:teaching.length},payload,digest:digest(payload),
    trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
} finally {e.close();}
