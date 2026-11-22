/** Only unmodified released Engine/loadSystem APIs create positive input rows.
 * SQL at the end reads final cells; it never manufactures producer history. */
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant='changed-candidate']=process.argv.slice(1);
const variants=['changed-candidate','unchanged-candidate','repeated-corrections','partial-reading','plan-checks','new-page','changed-preparation','repeated-stage','post-rejection-read','post-review-plan-checks','post-publication-plan','approval-settlement','rewritten-new-page','approved-dependency-probe'];
if(!variants.includes(variant))throw Error('Unknown correction-history variant.');
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const at='2026-11-01T05:00:00.000Z';let tick=0,sequence=0;
const e=new Engine(database,()=>new Date(Date.parse(at)+tick++*1000).toISOString()),teaching=loadSystem();
const key=()=>`fictional-corrections-${++sequence}`,calls=[],cycles=[],readChecks=[];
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
 const own=call('contexts.open',()=>e.contexts.open(owner.token,'c-ownerx'));prepare(own.token,own.entry);prepare(own.token,memoir.index);prepare(own.token,'sys_owner');
 const input={role:'reorganization',assignment:'Make Delivery require Packing as additional context. Preserve all existing pages, facts and canonical parents. Correct its explanatory wording as necessary; a new Schedule child may clarify the existing opening time, and Packing may require Reference where useful.',required:[memoir.index],sources:[seed.source]};
 const queued=call('manager.queueLaunch',()=>e.manager.queueLaunch(own.token,input,key()));
 const launch=call('manager.admitLaunch',()=>e.manager.admitLaunch(memoir.memoir,'reorganization',1000,key()));
 const structural=call('tasks.start',()=>e.tasks.start(launch.task,'correction-writer',key()));prepare(structural.token,structural.entry);for(const page of structural.required)prepare(structural.token,page);
 for(const page of [reference,packing,delivery,gate])prepare(structural.token,page);
 const assignmentSource=e.store.get(launch.task).data.assignmentSource,sources=[seed.source,assignmentSource];
 for(const source of sources)call('sourceRead',()=>e.sourceRead(structural.token,source));
 let plan='Preserve every factual statement and original source, commission the named requirement, and verify the proposed explanation through independent correction rounds.';
 let checks={original:'Read the published pages and complete original commissioning assignment.',preservation:'Preserve all factual statements and original sources.',connections:'Keep canonical parents and the commissioned local preparation.'};
 call('tasks.scratchpad',()=>e.tasks.scratchpad(structural.token,plan,key()));
 call('reorganizationCheck',()=>e.reorganizationCheck(structural.token,checks,key()));
 call('reorganizationProtect',()=>e.reorganizationProtect(structural.token,['changed-preparation','approval-settlement'].includes(variant)?[delivery,packing]:[delivery],false,key()));
 const initialBody=e.store.get(delivery).data.body;let initialNewPage;
 if(variant==='rewritten-new-page')initialNewPage=call('draft',()=>e.draft(structural.token,null,markdown('Schedule','The gate opens at nine.[^1]'+note),key())).page;
 call('draft',()=>e.draft(structural.token,delivery,markdown('Delivery',initialBody+(initialNewPage?`\n\n[[${initialNewPage}]] explains the existing opening time.`:''),[packing]),key()));
 const reviews=[],packets=[],verdicts=[],expectedRefusals=[],writerPlans=[plan],writerChecks=[checks];
 const requestReview=()=>{const result=call('review',()=>e.review(structural.token,'Preserve the commissioned receiving context','Keep the source-qualified receiving facts while making the additional preparation useful.',sources,key()));reviews.push(result);return result;};
 const readSnapshot=(token,version,page)=>{let result=call('reviewPage',()=>e.reviewPage(token,version,page));if(result.status==='withheld'){for(const missing of result.missing)readSnapshot(token,version,missing.id);result=call('reviewPage',()=>e.reviewPage(token,version,page));}if(!['delivered','already_delivered'].includes(result.status))throw Error('Snapshot delivery failed.');};
 const first=requestReview();if(first.reviewers.length!==1)throw Error('Expected one independent reviewer.');
 const reviewer=call('tasks.start',()=>e.tasks.start(first.reviewers[0],'correction-reviewer',key()));prepare(reviewer.token,reviewer.entry);for(const page of reviewer.required)prepare(reviewer.token,page);
 const inspect=(all=true)=>{const packet=call('reviewStage',()=>e.reviewStage(reviewer.token));packets.push(packet);if(all)for(const version of ['old','proposed'])for(const page of packet.readingRequired[version]){if(variant==='approval-settlement'&&packets.length>1&&version==='proposed'&&page===delivery)continue;readSnapshot(reviewer.token,version,page);}return packet;};
 const refuse=(operation,action,code)=>{try{call(operation,action);}catch(error){if(error.code!==code)throw error;expectedRefusals.push({operation,code:error.code,message:error.message});return;}throw Error(`Expected ${code}`);};
 inspect(!['partial-reading','post-rejection-read'].includes(variant));if(variant==='repeated-stage')inspect();for(const source of sources)call('sourceRead',()=>e.sourceRead(reviewer.token,source));
 let current=first,newPage=initialNewPage;
 if(variant==='approved-dependency-probe'){
   verdicts.push(call('reviewVerdict',()=>e.reviewVerdict(reviewer.token,current.token,true,checks,key())));
   call('tasks.finish',()=>e.tasks.finish(reviewer.token,'success','Verified the initial exact proposal.',key()));
   const rival=begin('The Orchard coordinates receiving and packing. Its introduction may describe those practical subjects more clearly.'),rw=start(rival);
   call('sourceRead',()=>e.sourceRead(rw.token,seed.source));
   edit(rival,rw,memoir.index,[{old:'The Orchard coordinates receiving and packing.',new:'The Orchard coordinates the practical subjects of receiving and packing.'}]);
   commit(rival,rw,review(rival,rw));finish(rival,rw,[memoir.index]);
   prepare(structural.token,memoir.index);
   refuse('publish.stale',()=>e.publish(structural.token,current.token,key()),'stale_review');
   current=requestReview();inspect();
 }else{
   const rounds=variant==='repeated-corrections'?3:1;
   for(let round=0;round<rounds;round++){
     const finding={...checks,preservation:round===0?'Clarify how the receiving explanation retains its original scope before approval.':`Check correction ${round+1} and retain the original qualified scope.`};
     verdicts.push(call('reviewVerdict',()=>e.reviewVerdict(reviewer.token,current.token,false,finding,key())));
     refuse('publish.unapproved',()=>e.publish(structural.token,current.token,key()),'independent_review_required');
     if(variant==='post-rejection-read')inspect();
     if(variant==='plan-checks'){
       plan='Apply the reviewer request by clarifying the original scope, preserving the unchanged facts, parent tree and source. Then examine the complete revised candidate.';
       checks={...checks,preservation:'Compared the clarification against the exact original scope and every retained factual statement.'};
       call('tasks.scratchpad',()=>e.tasks.scratchpad(structural.token,plan,key()));writerPlans.push(plan);
       call('reorganizationCheck',()=>e.reorganizationCheck(structural.token,checks,key()));writerChecks.push(checks);
     }
     if(variant==='new-page'){
       newPage=call('draft',()=>e.draft(structural.token,null,markdown('Schedule','The delivery gate opens at nine.[^1]'+note),key())).page;
       call('draft',()=>e.draft(structural.token,delivery,markdown('Delivery',initialBody+`\n\n[[${newPage}]] explains the existing opening time.`,[packing]),key()));
     }else if(variant==='rewritten-new-page'){
       call('draft',()=>e.draft(structural.token,newPage,markdown('Schedule','The delivery gate opens at nine.[^1]'+note),key()));
     }else if(['changed-preparation','approval-settlement'].includes(variant)){
       call('draft',()=>e.draft(structural.token,packing,markdown('Packing',e.store.get(packing).data.body,[reference]),key()));
     }else if(variant!=='unchanged-candidate'&&(variant!=='repeated-corrections'||round!==1)){
       const clarification=round===2?'This receiving description retains the originally recorded practical scope.':'This receiving description keeps its originally recorded scope.';
       call('draft',()=>e.draft(structural.token,delivery,markdown('Delivery',initialBody+'\n\n'+clarification,[packing]),key()));
     }
     const prior=current;current=requestReview();
     if(current.reviewers[0]!==reviewer.task&&current.reviewers[0]!==first.reviewers[0])throw Error('Correction changed reviewer identity.');
     refuse('reviewVerdict.stale',()=>e.reviewVerdict(reviewer.token,prior.token,true,checks,key()),'stale_review');
     refuse('reviewVerdict.undelivered',()=>e.reviewVerdict(reviewer.token,current.token,true,checks,key()),'stage_not_delivered');
     inspect();if(variant==='repeated-stage')inspect();
   }
 }
 verdicts.push(call('reviewVerdict',()=>e.reviewVerdict(reviewer.token,current.token,true,checks,key())));
 call('tasks.finish',()=>e.tasks.finish(reviewer.token,'success','Verified every correction and the exact final proposal against the original source and assignment.',key()));
 if(variant==='post-review-plan-checks'){
   plan='The final reviewed candidate is ready; retain its original structural checks while noting the completed comparison.';
   checks={...checks,preservation:'Final comparison confirmed that the approved proposal preserves the facts and context.'};
   call('tasks.scratchpad',()=>e.tasks.scratchpad(structural.token,plan,key()));writerPlans.push(plan);
   call('reorganizationCheck',()=>e.reorganizationCheck(structural.token,checks,key()));writerChecks.push(checks);
 }
 const publication=call('publish',()=>e.publish(structural.token,current.token,key()));
 if(variant==='post-publication-plan'){plan='Published the independently approved proposal; retain the final task outcome and original evidence.';call('tasks.scratchpad',()=>e.tasks.scratchpad(structural.token,plan,key()));writerPlans.push(plan);}
 call('tasks.finish',()=>e.tasks.finish(structural.token,'success','Applied the commissioned preparation and reviewer-requested corrections, preserving facts, sources and canonical parents.',key()));
 const reader=call('contexts.open',()=>e.contexts.open(member.token,'c-observe'));prepare(reader.token,reader.entry);prepare(reader.token,memoir.index);
 readChecks.push({page:delivery,result:call('read',()=>e.read(reader.token,delivery))});prepare(reader.token,delivery);readChecks.push({page:gate,result:call('read',()=>e.read(reader.token,gate))});
 if(e.store.list('task').some(t=>t.state!=='finished'))throw Error('Unfinished task remains.');
 if(e.store.list('freeze',{state:'active'}).length)throw Error('Live protection remains.');
 const pendingMessages=e.store.list('message',{state:'pending'});if(pendingMessages.length!==1)throw Error('The owner result responsibility was lost.');
 const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
 for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?{$bytes:Buffer.from(value).toString('base64')}:value])));
 const payload={schema,tables};process.stdout.write(JSON.stringify({scenario:{at,variant,memoir,owner,member,sibling,siblingOwner,siblingContext,contextLabel,outside,reader,delivery,packing,reference,gate,newPage,cycles,readChecks,own,input,queued,launch,structural,assignmentSource,reviewer,reviews,packets,verdicts,expectedRefusals,writerPlans,writerChecks,publication,pendingMessages},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:teaching.length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
