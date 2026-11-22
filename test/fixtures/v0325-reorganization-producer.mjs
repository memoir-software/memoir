/** Run only in an immutable af668edc archive. Every row is created by the
 * released Engine: no fixture row writes, candidate imports or provider calls. */
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant]=process.argv.slice(1);
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const at='2026-10-31T14:00:00.000Z';
let tick=0,sequence=0;
const e=new Engine(database,()=>new Date(Date.parse(at)+tick++*1000).toISOString()),teaching=loadSystem();
const key=()=>`fictional-reorganization-${++sequence}`,calls=[];
function call(operation,action){const result=action();calls.push({operation,result});return result;}
function prepare(token,page){
  for(const required of e.preparationStatus(token,page))if(!required.delivered){
    const result=call('read',()=>e.read(token,required.id));
    if(result.status!=='delivered')throw Error(`Withheld ${required.id}`);
  }
}
function start(task,name){
  const worker=call('tasks.start',()=>e.tasks.start(task,name,key()));
  prepare(worker.token,worker.entry);for(const page of worker.required)prepare(worker.token,page);
  return worker;
}
const markdown=(title,body)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const checks={original:'Compared each fictional workshop observation and qualification with the four retained source excerpts.',
  preservation:'Every observation and its attribution remain in the proposed subject pages, with the same fictional scope.',
  connections:'Checked the canonical index routes to all four subject pages and their unchanged empty additional requirements.'};
function readSnapshot(token,version,page){
  let result=call('reviewPage',()=>e.reviewPage(token,version,page));
  if(result.status==='withheld'){
    for(const missing of result.missing)readSnapshot(token,version,missing.id);
    result=call('reviewPage',()=>e.reviewPage(token,version,page));
  }
  if(!['delivered','already_delivered'].includes(result.status))throw Error('Snapshot delivery failed.');
}
try{
  e.installSystem(teaching);
  const memoir=call('found',()=>e.found('Fictional v0.3.25 workshop','found-workshop'));
  const owner=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional workshop owner',true));
  const member=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional workshop member'));
  call('fund',()=>e.fund(memoir.memoir,20000,'workshop-fund'));
  const sibling=call('found',()=>e.found('Fictional unrelated pottery','found-pottery'));
  const siblingOwner=call('createAccount',()=>e.createAccount(sibling.memoir,'Fictional pottery owner',true));
  call('fund',()=>e.fund(sibling.memoir,variant==='shared'?20000:23,'pottery-fund'));
  const siblingContext=call('contexts.open',()=>e.contexts.open(siblingOwner.token,'c-sibctx'));
  prepare(siblingContext.token,siblingContext.entry);prepare(siblingContext.token,sibling.index);
  function produce(memoir,accountToken,contextLabel){
  const outside=call('contexts.open',()=>e.contexts.open(accountToken,contextLabel));
  prepare(outside.token,outside.entry);prepare(outside.token,memoir.index);
  const subjects=['Harvest','Packing','Transport','Storage'];
  const observations=subjects.map(subject=>Array.from({length:30},(_,i)=>`${subject} observation ${i+1}: the fictional workshop retained this numbered note with its original local qualification.`).join('\n\n'));
  const submittedSources=observations.map((content,i)=>call('unsent.source',()=>e.unsent.source(outside.token,memoir.memoir,
    {title:`Fictional workshop ${subjects[i].toLowerCase()} notes, October 31 2026`,content},key())));
  const item=call('unsent.add',()=>e.unsent.add(outside.token,memoir.memoir,{kind:'memory',
    text:'Retain the four supplied fictional workshop note groups with every numbered observation and its local qualification. These are fictional observations, not facts about any real organization.',pages:[memoir.index]},key()));
  const sent=call('unsent.send',()=>e.unsent.send(outside.token,memoir.memoir,key())),batch=sent.batches[0].batch;
  const launch=call('tasks.launchBatch',()=>e.tasks.launchBatch(batch,1000,key())),worker=start(launch.task,`${contextLabel}-memory-run`);
  prepare(worker.token,memoir.index);call('batches.read',()=>e.batches.read(worker.token));
  const sources=e.store.get(batch).data.sources;
  const sections=subjects.map((subject,i)=>`## ${subject}\n\nThe fictional workshop's ${subject.toLowerCase()} notes record the following observations.[^${i+1}]\n\n${observations[i]}`);
  const definitions=sources.map((source,i)=>`[^${i+1}]: ${source}`);
  const introduction='This fictional workshop keeps qualified observations by operational subject. These invented notes demonstrate preserved source evidence.';
  call('draft',()=>e.draft(worker.token,memoir.index,markdown('Index',[introduction,...sections,...definitions].join('\n\n')),key()));
  const review=call('review',()=>e.review(worker.token,'Retain fictional workshop notes','Keep the supplied numbered observations and their explicit fictional qualifications.',sources,key()));
  const publication=call('publish',()=>e.publish(worker.token,review.token,key()));
  call('batches.confirm',()=>e.batches.confirm(worker.token,{item:1,result:'saved',pages:[memoir.index]},key()));
  call('tasks.finish',()=>e.tasks.finish(worker.token,'success','Saved all four fictional note groups with retained source evidence.',key()));
  const automatic=call('launchAutomaticReorganization',()=>e.launchAutomaticReorganization(memoir.memoir,10000,key()));
  if(!automatic.task)throw Error('Oversized index did not produce an automatic assignment.');
  const structural=start(automatic.task,`${contextLabel}-structural-run`);
  prepare(structural.token,memoir.index);
  for(const source of sources)call('sourceRead',()=>e.sourceRead(structural.token,source));
  call('tasks.scratchpad',()=>e.tasks.scratchpad(structural.token,'Preserve every numbered observation in its operational subject child; keep a short discoverable index, exact sources and qualifications. Check each original source before splitting.',key()));
  call('reorganizationCheck',()=>e.reorganizationCheck(structural.token,checks,key()));
  call('reorganizationProtect',()=>e.reorganizationProtect(structural.token,[memoir.index],false,key()));
  const children=subjects.map((subject,i)=>call('draft',()=>e.draft(structural.token,null,
    markdown(`${subject} observations`,`${sections[i].slice(sections[i].indexOf('\n\n')+2)}\n\n${definitions[i]}`),key())).page);
  call('draft',()=>e.draft(structural.token,memoir.index,markdown('Index',introduction+'\n\n'+children.map((page,i)=>`[[${page}]] preserves the ${subjects[i].toLowerCase()} observations with their original qualifications and source.`).join('\n\n')),key()));
  call('reorganizationCheck',()=>e.reorganizationCheck(structural.token,checks,key()));
  const structuralReview=call('review',()=>e.review(structural.token,'Organize fictional workshop notes','Keep every observation and qualification under its subject, with explicit canonical routes from the index.',sources,key()));
  if(structuralReview.reviewers.length!==1)throw Error('Expected one real independent reviewer.');
  const reviewer=start(structuralReview.reviewers[0],`${contextLabel}-reviewer-run`);
  // The released reviewer may inspect a frozen page before requesting its
  // first stage packet; that packet must describe the remaining reads.
  if(variant==='pages-first')readSnapshot(reviewer.token,'old',memoir.index);
  const packet=call('reviewStage',()=>e.reviewStage(reviewer.token));
  for(const version of ['old','proposed'])for(const page of packet[version])readSnapshot(reviewer.token,version,page.id);
  for(const source of sources)call('sourceRead',()=>e.sourceRead(reviewer.token,source));
  const verdict=call('reviewVerdict',()=>e.reviewVerdict(reviewer.token,structuralReview.token,true,checks,key()));
  call('tasks.finish',()=>e.tasks.finish(reviewer.token,'success','Compared the proposed subject pages to every original note and source; all qualifications and canonical routes remain.',key()));
  const structuralPublication=call('publish',()=>e.publish(structural.token,structuralReview.token,key()));
  call('tasks.finish',()=>e.tasks.finish(structural.token,'success','Organized all fictional notes into four subject pages and shortened the index; no original qualification or source was discarded.',key()));
  const automaticResults=e.store.list('automatic-result',{memoir:memoir.memoir,state:'pending'});
  if(automaticResults.length!==1)throw Error('Expected the real pending automatic manager result.');
  return {contextLabel,outside,subjects,observations,submittedSources,item,sent,batch,launch,worker,sources,review,publication,
    automatic,structural,children,structuralReview,reviewer,verdict,structuralPublication,automaticResult:automaticResults[0].id};
  }
  const siblingWork=variant==='shared'?produce(sibling,siblingOwner.token,'c-pottry'):undefined;
  const work=produce(memoir,member.token,'c-workcx');
  if(e.store.list('task').some(t=>!['finished','failed','stopped'].includes(t.state)))throw Error('Unfinished task remains.');
  if(e.store.list('freeze',{state:'active'}).length)throw Error('Live protection remains.');
  const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
  for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>
    Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?{$bytes:Buffer.from(value).toString('base64')}:value])));
  const payload={schema,tables};
  process.stdout.write(JSON.stringify({scenario:{at,memoir,owner,member,sibling,siblingOwner,siblingContext,...work,...(siblingWork?{siblingWork}:{})},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:teaching.length},payload,digest:digest(payload),
    trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
