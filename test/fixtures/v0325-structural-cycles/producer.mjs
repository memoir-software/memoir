/** Only unmodified released Engine/loadSystem APIs create positive input rows.
 * SQL at the end reads final cells; it never manufactures producer history. */
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant='same-page']=process.argv.slice(1);
const variants=['same-page','same-content','new-page-repeat-derived', 'disjoint-pages', 'new-page', 'writer-between-stages', 'later-publisher-context', 'corrections-each-stage', 'later-reviewer-handoff', 'three-stages', 'ordinary-between-stages', 'ordinary-after-stages', 'automatic-partial', 'automatic-handoff'];
if(!variants.includes(variant))throw Error('Unknown structural-cycle variant.');
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const at='2026-11-01T05:00:00.000Z';let tick=0,sequence=0;
const e=new Engine(database,()=>new Date(Date.parse(at)+tick++*1000).toISOString()),teaching=loadSystem();
const key=()=>`fictional-structural-cycles-${++sequence}`,calls=[],cycles=[],readChecks=[];
function call(operation,action){try{const result=action();calls.push({operation,result});return result;}catch(error){calls.push({operation,error:{code:error.code,message:error.message}});throw error;}}
function prepare(token,page){for(const required of e.preparationStatus(token,page))if(!required.delivered){const result=call('read',()=>e.read(token,required.id));if(result.status!=='delivered')throw Error(`Withheld ${required.id}`);}}
const markdown=(title,body,requires=[])=>`---\nrequires: ${JSON.stringify(requires)}\n---\n# ${title}\n\n${body}`;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
try{
 e.installSystem(teaching);
 const memoir=call('found',()=>e.found('Fictional navigation Orchard','found-orchard'));
 const owner=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard owner',true));
 const member=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard member'));
 call('fund',()=>e.fund(memoir.memoir,2000,'orchard-fund'));
 const sibling=call('found',()=>e.found('Fictional unrelated pottery','found-pottery'));
 const siblingOwner=call('createAccount',()=>e.createAccount(sibling.memoir,'Fictional pottery owner',true));
 call('fund',()=>e.fund(sibling.memoir,23,'pottery-fund'));
 const siblingContext=call('contexts.open',()=>e.contexts.open(siblingOwner.token,'c-sibctx'));prepare(siblingContext.token,siblingContext.entry);prepare(siblingContext.token,sibling.index);
 const contextLabel='c-navigx',outside=call('contexts.open',()=>e.contexts.open(member.token,contextLabel));prepare(outside.token,outside.entry);prepare(outside.token,memoir.index);
 function begin(text){
  call('unsent.source',()=>e.unsent.source(outside.token,memoir.memoir,{title:'Fictional Orchard operations notice, November 1 2026',content:text},key()));
  const itemNumbers=[call('unsent.add',()=>e.unsent.add(outside.token,memoir.memoir,{kind:'memory',text,pages:[memoir.index]},key())).item];
  const sent=call('unsent.send',()=>e.unsent.send(outside.token,memoir.memoir,key())),batch=sent.batches[0].batch,launch=call('tasks.launchBatch',()=>e.tasks.launchBatch(batch,1000,key()));
  const c={itemNumbers,sent,batch,launch,sessions:[],handoffs:[],reviews:[],publications:[],confirmations:[],drafts:[],edits:[],reverts:[],source:e.store.get(batch).data.sources[0]};cycles.push(c);return c;
 }
 function start(c){const w=call('tasks.start',()=>e.tasks.start(c.launch.task,`navigation-run-${cycles.length}-${c.sessions.length+1}`,key()));c.sessions.push(w);prepare(w.token,w.entry);for(const p of w.required)prepare(w.token,p);prepare(w.token,memoir.index);call('batches.read',()=>e.batches.read(w.token));call('sourceRead',()=>e.sourceRead(w.token,c.source));return w;}
 function write(c,w,page,text){const input={page,text},result=call('draft',()=>e.draft(w.token,page,text,key()));c.drafts.push({session:w.session,input,result});return result;}
 function edit(c,w,page,edits){const input={page,edits},result=call('draftEdit',()=>e.draftEdit(w.token,page,undefined,edits,key()));c.edits.push({session:w.session,input,result});return result;}
 function review(c,w){for(const source of cycles.map(c=>c.source))call('sourceRead',()=>e.sourceRead(w.token,source));const r=call('review',()=>e.review(w.token,'Preserve useful local navigation','Keep each canonical parent and the exact optional links and preparation declarations.',cycles.map(c=>c.source),key()));c.reviews.push(r);return r;}
 function commit(c,w,r){c.publications.push(call('publish',()=>e.publish(w.token,r.token,key())));}
 function finish(c,w,pages,saved=true){const input=saved?{item:c.itemNumbers[0],result:'saved',pages}:{item:c.itemNumbers[0],result:'not_saved',pages,reason:'The navigation draft was explicitly discarded without changing published knowledge.'};c.confirmations.push({session:w.session,input,result:call('batches.confirm',()=>e.batches.confirm(w.token,input,key()))});c.outcome=saved?'success':'unable';c.completion=saved?'Saved the fictional operational knowledge and useful navigation. No reader-facing issue found.':'Discarded the proposed navigation draft; earlier knowledge remains unchanged.';call('tasks.finish',()=>e.tasks.finish(w.token,c.outcome,c.completion,key()));}
 const seed=begin('Deliveries use the east gate. It opens at nine. Packing uses red crates. Reference explains the receiving labels. Gate staff check each delivery.');
 const sw=start(seed),note=`\n\n[^1]: ${seed.source}`;
 const reference=write(seed,sw,null,markdown('Reference','Receiving labels identify the delivery area.[^1]'+note)).page;
 const packing=write(seed,sw,null,markdown('Packing','Packing uses red crates.[^1]'+note)).page;
 const gate=write(seed,sw,null,markdown('Gate','Gate staff check each delivery.[^1]'+note)).page;
 const delivery=write(seed,sw,null,markdown('Delivery',`Deliveries use the east gate.[^1]\n\nIt opens at nine.[^1]\n\n[[${gate}]] explains the gate checks.`+note)).page;
 write(seed,sw,memoir.index,markdown('Index',`The Orchard coordinates receiving and packing.[^1]\n\n[[${delivery}]] describes receiving.\n\n[[${packing}]] explains crate preparation.\n\n[[${reference}]] explains receiving labels.`+note));
 commit(seed,sw,review(seed,sw));finish(seed,sw,[memoir.index,delivery,packing,reference,gate]);
 const automatic=variant.startsWith('automatic-'),deliveryBase=e.store.get(delivery).data.body;
 const automaticChildren=[];let automaticChunks,automaticSource;
 if(automatic){
  const paragraph='The fictional receiving crew checks each east-gate delivery against its recorded local instructions and retains the source qualification.';
  automaticChunks=Array.from({length:4},(_,group)=>Array.from({length:16},(_,n)=>`Recorded receiving group ${group+1}, observation ${n+1}: ${paragraph}`).join('\n\n'));
  const extra=begin('The fictional receiving crew checks each east-gate delivery against its recorded local instructions and retains the source qualification. The numbered observations are repeated instances of this same fictional practice.');
  automaticSource=extra.source;const ew=start(extra);prepare(ew.token,delivery);
  write(extra,ew,delivery,markdown('Delivery',deliveryBase+'\n\n'+automaticChunks.join('\n\n')+'[^2]\n\n[^2]: '+automaticSource));
  commit(extra,ew,review(extra,ew));finish(extra,ew,[delivery]);
 }
 const own=call('contexts.open',()=>e.contexts.open(owner.token,'c-ownerx'));prepare(own.token,own.entry);prepare(own.token,memoir.index);prepare(own.token,'sys_owner');
 const input={role:'reorganization',assignment:'Improve the receiving explanation in coherent stages. Preserve facts and sources, all existing pages and their canonical parents. Delivery may require Packing, and Packing may require Reference. A new Schedule child may explain the existing gate hours. Complete each stage with independent review, and retain a clear plan for the remaining work.',required:[memoir.index],sources:[seed.source]};
 const queued=automatic?undefined:call('manager.queueLaunch',()=>e.manager.queueLaunch(own.token,input,key()));
 const launch=automatic?call('launchAutomaticReorganization',()=>e.launchAutomaticReorganization(memoir.memoir,1000,key())):call('manager.admitLaunch',()=>e.manager.admitLaunch(memoir.memoir,'reorganization',1000,key()));
 const assignmentSource=e.store.get(launch.task).data.assignmentSource;
 const sources=()=>[...cycles.map(c=>c.source),...(assignmentSource?[assignmentSource]:[])];
 const writerSessions=[],writerHandoffs=[],reviewerSessions=[],reviewerHandoffs=[],stages=[],expectedRefusals=[];
 let structural;
 function startWriter(){structural=call('tasks.start',()=>e.tasks.start(launch.task,`cycle-writer-${writerSessions.length+1}`,key()));writerSessions.push(structural);prepare(structural.token,structural.entry);for(const p of structural.required)prepare(structural.token,p);for(const p of [memoir.index,reference,packing,delivery,gate,...automaticChildren])prepare(structural.token,p);for(const source of sources())call('sourceRead',()=>e.sourceRead(structural.token,source));}
 function handoffWriter(label){writerHandoffs.push({session:structural.session,result:call('tasks.handoff',()=>e.tasks.handoff(structural.token,`Continue the same structural assignment: ${label}. Completed publications are preserved; read the current published graph and any retained draft before further work.`,key()))});startWriter();}
 function ordinary(label,page){const c=begin(`Keep the earlier source-qualified facts and note this later fictional ${label} observation.`),w=start(c);prepare(w.token,page);write(c,w,page,markdown(e.store.get(page).data.title,e.store.get(page).data.body+`\n\nThe later fictional ${label} observation retains the earlier recorded facts.[^later]\n\n[^later]: ${c.source}`,e.store.get(page).data.requires));commit(c,w,review(c,w));finish(c,w,[page]);return c;}
 function readSnapshot(token,version,page){let result=call('reviewPage',()=>e.reviewPage(token,version,page));if(result.status==='withheld'){for(const missing of result.missing)readSnapshot(token,version,missing.id);result=call('reviewPage',()=>e.reviewPage(token,version,page));}if(!['delivered','already_delivered'].includes(result.status))throw Error('Snapshot delivery failed.');}
 startWriter();let newPage;
 for(let i=0;i<(variant==='three-stages'?3:2);i++){
  if(i&&['writer-between-stages','automatic-handoff'].includes(variant))handoffWriter('start the next independently reviewed publication');
  if(i&&variant==='ordinary-between-stages')ordinary('between-stage',delivery);
  for(const p of [memoir.index,reference,packing,delivery,gate,...automaticChildren])prepare(structural.token,p);
  for(const source of sources())call('sourceRead',()=>e.sourceRead(structural.token,source));
  const plan=`Stage ${i+1}: preserve the original facts and source qualifications, publish a coherent receiving improvement, and retain the remaining assignment.`;
  const checks={original:`Stage ${i+1}: read the current published bases and original sources.`,preservation:`Stage ${i+1}: preserve every supported fact and source qualification.`,connections:`Stage ${i+1}: preserve canonical parents and the commissioned local recommendations.`};
  call('tasks.scratchpad',()=>e.tasks.scratchpad(structural.token,plan,key()));call('reorganizationCheck',()=>e.reorganizationCheck(structural.token,checks,key()));
  if(i&&variant==='new-page-repeat-derived')prepare(structural.token,newPage);
  const target=i&&variant==='new-page-repeat-derived'?newPage:i&&variant==='disjoint-pages'?packing:delivery;
  const protection=call('reorganizationProtect',()=>e.reorganizationProtect(structural.token,[target],false,key()));
  const stage={number:i+1,plan,checks,target,protection,writerSession:structural.session,reviews:[],packets:[],verdicts:[],reviewerSessions:[],reviewerHandoffs:[],drafts:[]};stages.push(stage);
  function draft(page,text){const result=call('draft',()=>e.draft(structural.token,page,text,key()));stage.drafts.push({session:structural.session,page,text,result});return result;}
  if(automatic){
   const from=i?1:0,to=i?4:1;
   for(let n=from;n<to;n++)automaticChildren.push(draft(null,markdown(`Receiving observations ${n+1}`,automaticChunks[n]+'[^2]\n\n[^2]: '+automaticSource)).page);
   const remaining=i?'':automaticChunks.slice(1).join('\n\n')+'[^2]\n\n[^2]: '+automaticSource;
   const body=deliveryBase+'\n\n'+automaticChildren.map((id,n)=>`[[${id}]] preserves receiving observation group ${n+1}.`).join('\n\n')+(remaining?'\n\n'+remaining:'');
   draft(delivery,markdown('Delivery',body));
  }else{
   let body=e.store.get(target).data.body+(i&&['same-content','new-page-repeat-derived'].includes(variant)?'':`\n\nThis coherent stage ${i+1} preserves the originally recorded receiving scope.`);
   if(i&&variant==='new-page'||!i&&variant==='new-page-repeat-derived'){newPage=draft(null,markdown('Schedule','The gate opens at nine.[^1]'+note)).page;body+=`\n\n[[${newPage}]] explains the existing opening time.`;}
   draft(target,markdown(e.store.get(target).data.title,body,target===newPage?[]:target===packing?[reference]:[packing]));
  }
  if(!i&&variant==='new-page-repeat-derived'){prepare(structural.token,newPage);draft(newPage,markdown('Schedule','The gate opens at nine.[^1]'+note));}
  const requestReview=()=>{const r=call('review',()=>e.review(structural.token,`Receiving stage ${i+1}`,`Preserve the factual scope and original evidence in stage ${i+1}.`,sources(),key()));stage.reviews.push(r);return r;};
  let current=requestReview();if(current.reviewers.length!==1)throw Error('Expected one independent reviewer for this publication stage.');
  let reviewer;
  function startReviewer(){reviewer=call('tasks.start',()=>e.tasks.start(current.reviewers[0],`cycle-reviewer-${i+1}-${stage.reviewerSessions.length+1}`,key()));stage.reviewerSessions.push(reviewer);reviewerSessions.push(reviewer);prepare(reviewer.token,reviewer.entry);for(const p of reviewer.required)prepare(reviewer.token,p);for(const source of sources())call('sourceRead',()=>e.sourceRead(reviewer.token,source));}
  function inspect(){const packet=call('reviewStage',()=>e.reviewStage(reviewer.token));stage.packets.push(packet);for(const version of ['old','proposed'])for(const page of packet.readingRequired[version])readSnapshot(reviewer.token,version,page);}
  startReviewer();inspect();
  if(variant==='corrections-each-stage'){
   stage.verdicts.push(call('reviewVerdict',()=>e.reviewVerdict(reviewer.token,current.token,false,{...checks,preservation:`Clarify the limited recorded scope in stage ${i+1}.`},key())));
   const result=draft(target,markdown(e.store.get(target).data.title,stage.drafts.at(-1).text.split('\n\n').slice(1).join('\n\n')+'\n\nThis stage preserves the original stated limitations.',target===newPage?[]:target===packing?[reference]:[packing]));
   current=requestReview();inspect();
  }
  if(i&&variant==='later-reviewer-handoff'){
   const h={session:reviewer.session,result:call('tasks.handoff',()=>e.tasks.handoff(reviewer.token,'Continue the exact second-stage review and reestablish current preparation in the successor context.',key()))};stage.reviewerHandoffs.push(h);reviewerHandoffs.push(h);startReviewer();inspect();
  }
  stage.verdicts.push(call('reviewVerdict',()=>e.reviewVerdict(reviewer.token,current.token,true,checks,key())));
  call('tasks.finish',()=>e.tasks.finish(reviewer.token,'success',`Verified every source qualification and the exact coherent stage ${i+1}.`,key()));
  if(i&&variant==='later-publisher-context')handoffWriter('publish the second stage approved in the previous writer context');
  stage.publication=call('publish',()=>e.publish(structural.token,current.token,key()));stage.publishedSession=structural.session;
  stage.publishedTarget=structuredClone(e.store.get(target).data);stage.publishedState={protection:e.store.list('freeze',{actor:launch.task}),drafts:e.store.list('draft',{actor:launch.task}),checks:e.store.get('reorganization:'+launch.task)};
  if(automatic&&i===0){try{call('tasks.finish.oversized',()=>e.tasks.finish(structural.token,'success','Not yet complete; this probe must refuse an oversized target.',key()));throw Error('Expected automatic completion refusal.');}catch(error){if(error.code!=='reorganization_target_size')throw error;expectedRefusals.push({operation:'tasks.finish.oversized',code:error.code,message:error.message});}}
 }
 call('tasks.scratchpad',()=>e.tasks.scratchpad(structural.token,'All coherent stages are published; preserve their distinct plans and reviews for future inspection.',key()));
 call('reorganizationCheck',()=>e.reorganizationCheck(structural.token,{original:'All original evidence checked.',preservation:'All published stages preserve the original meaning.',connections:'Canonical routes and useful local recommendations remain valid.'},key()));
 call('tasks.finish',()=>e.tasks.finish(structural.token,'success','Completed every coherent structural stage with separate independent review; preserved facts, sources and canonical parents.',key()));
 if(variant==='ordinary-after-stages')ordinary('post-structural',delivery);
 const reader=call('contexts.open',()=>e.contexts.open(member.token,'c-observe'));prepare(reader.token,reader.entry);prepare(reader.token,memoir.index);
 readChecks.push({page:delivery,result:call('read',()=>e.read(reader.token,delivery))});prepare(reader.token,delivery);readChecks.push({page:gate,result:call('read',()=>e.read(reader.token,gate))});
 if(e.store.list('task').some(t=>t.state!=='finished'))throw Error('Unfinished task remains.');
 if(e.store.list('freeze',{state:'active'}).length)throw Error('Live protection remains.');
 const pendingMessages=e.store.list('message',{state:'pending'});if(pendingMessages.length!==(automatic?0:1))throw Error('The owner result responsibility was lost.');
 const automaticResults=e.store.list('automatic-result',{state:'pending'});if(automaticResults.length!==(automatic?1:0))throw Error('Automatic manager responsibility differs.');
 const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
 for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?{$bytes:Buffer.from(value).toString('base64')}:value])));
 const payload={schema,tables};process.stdout.write(JSON.stringify({scenario:{at,variant,memoir,owner,member,sibling,siblingOwner,siblingContext,contextLabel,outside,reader,delivery,packing,reference,gate,newPage,cycles,readChecks,own,input,queued,launch,structural,writerSessions,writerHandoffs,assignmentSource,reviewerSessions,reviewerHandoffs,stages,expectedRefusals,pendingMessages,automaticResults,automaticChildren},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:teaching.length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
