/** Only unmodified released Engine/loadSystem APIs create positive input rows.
 * SQL at the end reads final cells; it never manufactures producer history. */
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant='writer-after-draft']=process.argv.slice(1);
const variants=['writer-before-draft', 'writer-after-draft', 'writer-after-review', 'writer-after-approval', 'writer-after-publication', 'reviewer-before-packet', 'reviewer-partial-reading', 'reviewer-complete-reading', 'reviewer-waiting-revision', 'reviewer-after-verdict', 'combined-corrections', 'repeated-continuations', 'new-page-continuation', 'changed-preparation-continuation', 'reviewer-resumed-correction', 'automatic-split-continuation'];
if(!variants.includes(variant))throw Error('Unknown structural-continuation variant.');
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const at='2026-11-01T05:00:00.000Z';let tick=0,sequence=0;
const e=new Engine(database,()=>new Date(Date.parse(at)+tick++*1000).toISOString()),teaching=loadSystem();
const key=()=>`fictional-structural-continuation-${++sequence}`,calls=[],cycles=[],readChecks=[];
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
 const deliveryBase=e.store.get(delivery).data.body;let automaticChunks,automaticSource;
 if(variant==='automatic-split-continuation'){
  const paragraph='The fictional receiving crew checks each east-gate delivery against its recorded local instructions and retains the source qualification.';
  automaticChunks=Array.from({length:3},(_,group)=>Array.from({length:18},(_,n)=>`Recorded receiving group ${group+1}, observation ${n+1}: ${paragraph}`).join('\n\n'));
  const extra=begin('The fictional receiving crew checks each east-gate delivery against its recorded local instructions and retains the source qualification. The numbered observations are repeated instances of this same fictional practice.');
  automaticSource=extra.source;const ew=start(extra);prepare(ew.token,delivery);
  write(extra,ew,delivery,markdown('Delivery',deliveryBase+'\n\n'+automaticChunks.join('\n\n')+'[^2]\n\n[^2]: '+automaticSource));
  commit(extra,ew,review(extra,ew));finish(extra,ew,[delivery]);
 }
 const own=call('contexts.open',()=>e.contexts.open(owner.token,'c-ownerx'));prepare(own.token,own.entry);prepare(own.token,memoir.index);prepare(own.token,'sys_owner');
 const input={role:'reorganization',assignment:'Make Delivery require Packing as additional context. Preserve all existing pages, facts and canonical parents. Correct its explanatory wording as necessary; a new Schedule child may clarify the existing opening time, and Packing may require Reference where useful.',required:[memoir.index],sources:[seed.source]};
 const queued=variant==='automatic-split-continuation'?undefined:call('manager.queueLaunch',()=>e.manager.queueLaunch(own.token,input,key()));
 const launch=variant==='automatic-split-continuation'?call('launchAutomaticReorganization',()=>e.launchAutomaticReorganization(memoir.memoir,1000,key())):call('manager.admitLaunch',()=>e.manager.admitLaunch(memoir.memoir,'reorganization',1000,key()));
 let structural=call('tasks.start',()=>e.tasks.start(launch.task,'correction-writer',key()));prepare(structural.token,structural.entry);for(const page of structural.required)prepare(structural.token,page);
 for(const page of [reference,packing,delivery,gate])prepare(structural.token,page);
 const writerSessions=[structural],writerHandoffs=[],reviewerSessions=[],reviewerHandoffs=[];
 const assignmentSource=e.store.get(launch.task).data.assignmentSource,sources=[...cycles.map(c=>c.source),...(assignmentSource?[assignmentSource]:[])];
 for(const source of sources)call('sourceRead',()=>e.sourceRead(structural.token,source));
 let plan='Preserve every factual statement and original source, commission the named requirement, and verify the proposed explanation through independent correction rounds.';
 let checks={original:'Read the published pages and complete original commissioning assignment.',preservation:'Preserve all factual statements and original sources.',connections:'Keep canonical parents and the commissioned local preparation.'};
 call('tasks.scratchpad',()=>e.tasks.scratchpad(structural.token,plan,key()));
 call('reorganizationCheck',()=>e.reorganizationCheck(structural.token,checks,key()));
 call('reorganizationProtect',()=>e.reorganizationProtect(structural.token,variant==='changed-preparation-continuation'?[delivery,packing]:[delivery],false,key()));
 function writerHandoff(label){
  const previous=structural;
  const result=call('tasks.handoff',()=>e.tasks.handoff(previous.token,`Continue the unchanged commissioned assignment: ${label}. Preserve the original investigation, existing private branch and exact reviewer findings.`,key()));
  writerHandoffs.push({session:previous.session,result});
  structural=call('tasks.start',()=>e.tasks.start(launch.task,`continuation-writer-${writerSessions.length+1}`,key()));writerSessions.push(structural);
  prepare(structural.token,structural.entry);for(const page of structural.required)prepare(structural.token,page);
  for(const page of [reference,packing,delivery,gate])prepare(structural.token,page);
  for(const source of sources)call('sourceRead',()=>e.sourceRead(structural.token,source));
 }
 if(['writer-before-draft','repeated-continuations'].includes(variant))writerHandoff('continue before creating the candidate');
 const initialBody=e.store.get(delivery).data.body;let initialNewPage,automaticChildren;
 if(variant==='automatic-split-continuation')automaticChildren=automaticChunks.map((body,i)=>call('draft',()=>e.draft(structural.token,null,markdown(`Receiving observations ${i+1}`,body+'[^2]\n\n[^2]: '+automaticSource),key())).page);
 if(variant==='new-page-continuation')initialNewPage=call('draft',()=>e.draft(structural.token,null,markdown('Schedule','The gate opens at nine.[^1]'+note),key())).page;
 call('draft',()=>e.draft(structural.token,delivery,markdown('Delivery',(automaticChildren?deliveryBase+'\n\n'+automaticChildren.map((id,i)=>`[[${id}]] preserves receiving observation group ${i+1}.`).join('\n\n'):initialBody)+(initialNewPage?`\n\n[[${initialNewPage}]] explains the existing opening time.`:''),variant==='automatic-split-continuation'?[]:[packing]),key()));
 if(['writer-after-draft','new-page-continuation','repeated-continuations','automatic-split-continuation'].includes(variant))writerHandoff('read the retained draft and prepare its review');
 const reviews=[],packets=[],verdicts=[],expectedRefusals=[],writerPlans=[plan],writerChecks=[checks];
 const requestReview=()=>{const result=call('review',()=>e.review(structural.token,'Preserve the commissioned receiving context','Keep the source-qualified receiving facts while making the additional preparation useful.',sources,key()));reviews.push(result);return result;};
 const readSnapshot=(token,version,page)=>{let result=call('reviewPage',()=>e.reviewPage(token,version,page));if(result.status==='withheld'){for(const missing of result.missing)readSnapshot(token,version,missing.id);result=call('reviewPage',()=>e.reviewPage(token,version,page));}if(!['delivered','already_delivered'].includes(result.status))throw Error('Snapshot delivery failed.');};
 const first=requestReview();if(first.reviewers.length!==1)throw Error('Expected one independent reviewer.');
 if(variant==='writer-after-review')writerHandoff('retain the first review candidate while awaiting its independent review');
 let reviewer=call('tasks.start',()=>e.tasks.start(first.reviewers[0],'correction-reviewer',key()));prepare(reviewer.token,reviewer.entry);for(const page of reviewer.required)prepare(reviewer.token,page);
 reviewerSessions.push(reviewer);
 const reviewerHandoff=(label,resume=true)=>{
  const previous=reviewer,result=call('tasks.handoff',()=>e.tasks.handoff(previous.token,`Continue the original independent stage review: ${label}. Prior contexts supply retained evidence only; read this context's own preparation.`,key()));
  reviewerHandoffs.push({session:previous.session,result});if(resume)reviewerResume();
 };
 function reviewerResume(){
  reviewer=call('tasks.start',()=>e.tasks.start(first.reviewers[0],`continuation-reviewer-${reviewerSessions.length+1}`,key()));reviewerSessions.push(reviewer);
  prepare(reviewer.token,reviewer.entry);for(const page of reviewer.required)prepare(reviewer.token,page);
  for(const source of sources)call('sourceRead',()=>e.sourceRead(reviewer.token,source));
 }
 if(variant==='reviewer-before-packet')reviewerHandoff('continue before opening the candidate packet');
 const inspect=(all=true)=>{const packet=call('reviewStage',()=>e.reviewStage(reviewer.token));packets.push(packet);if(all)for(const version of ['old','proposed'])for(const page of packet.readingRequired[version]){if(variant==='approval-settlement'&&packets.length>1&&version==='proposed'&&page===delivery)continue;readSnapshot(reviewer.token,version,page);}return packet;};
 const refuse=(operation,action,code)=>{try{call(operation,action);}catch(error){if(error.code!==code)throw error;expectedRefusals.push({operation,code:error.code,message:error.message});return;}throw Error(`Expected ${code}`);};
 inspect(!['reviewer-partial-reading'].includes(variant));for(const source of sources)call('sourceRead',()=>e.sourceRead(reviewer.token,source));
 if(variant==='reviewer-partial-reading'){
   readSnapshot(reviewer.token,'old',delivery);
   reviewerHandoff('the old delivery page is checked; proposed reading remains');inspect();
 }
 if(['reviewer-complete-reading','repeated-continuations','reviewer-resumed-correction','automatic-split-continuation'].includes(variant)){
   reviewerHandoff('recheck the complete candidate in the new context');inspect();
   if(variant==='repeated-continuations'){reviewerHandoff('preserve the investigation and repeat current preparation');inspect();}
 }
 let current=first,newPage=initialNewPage;
 const rounds=['reviewer-waiting-revision','combined-corrections','changed-preparation-continuation','reviewer-resumed-correction'].includes(variant)?(variant==='combined-corrections'?2:1):0;
 for(let round=0;round<rounds;round++){
   const finding={...checks,preservation:`Clarify correction ${round+1} while retaining the original qualified scope.`};
   verdicts.push(call('reviewVerdict',()=>e.reviewVerdict(reviewer.token,current.token,false,finding,key())));
   refuse('publish.unapproved',()=>e.publish(structural.token,current.token,key()),'independent_review_required');
   if(['reviewer-waiting-revision','combined-corrections','changed-preparation-continuation'].includes(variant))reviewerHandoff('wait for the writer correction under the same assignment',false);
   if(['combined-corrections','changed-preparation-continuation'].includes(variant)){
     plan=`Continue correction ${round+1}, retaining the independent findings and original sources.`;
     call('tasks.scratchpad',()=>e.tasks.scratchpad(structural.token,plan,key()));writerPlans.push(plan);
     writerHandoff('apply the retained independent findings in this same task');
   }
   if(variant==='changed-preparation-continuation')call('draft',()=>e.draft(structural.token,packing,markdown('Packing',e.store.get(packing).data.body,[reference]),key()));
   else call('draft',()=>e.draft(structural.token,delivery,markdown('Delivery',initialBody+`\n\nThis receiving description retains the originally recorded practical scope after correction ${round+1}.`,[packing]),key()));
   current=requestReview();if(variant!=='reviewer-resumed-correction')reviewerResume();inspect();
 }
 verdicts.push(call('reviewVerdict',()=>e.reviewVerdict(reviewer.token,current.token,true,checks,key())));
 if(variant==='reviewer-after-verdict')reviewerHandoff('complete the approved review, retaining its exact original verdict');
 call('tasks.finish',()=>e.tasks.finish(reviewer.token,'success','Verified every correction and the exact final proposal against the original source and assignment.',key()));
 if(variant==='writer-after-approval')writerHandoff('publish the already independently approved candidate after fresh preparation');
 const publication=call('publish',()=>e.publish(structural.token,current.token,key()));
 if(variant==='writer-after-publication')writerHandoff('finish the already published assignment without a second publication');
 call('tasks.finish',()=>e.tasks.finish(structural.token,'success','Applied the commissioned preparation and reviewer-requested corrections, preserving facts, sources and canonical parents.',key()));
 const reader=call('contexts.open',()=>e.contexts.open(member.token,'c-observe'));prepare(reader.token,reader.entry);prepare(reader.token,memoir.index);
 readChecks.push({page:delivery,result:call('read',()=>e.read(reader.token,delivery))});prepare(reader.token,delivery);readChecks.push({page:gate,result:call('read',()=>e.read(reader.token,gate))});
 if(e.store.list('task').some(t=>t.state!=='finished'))throw Error('Unfinished task remains.');
 if(e.store.list('freeze',{state:'active'}).length)throw Error('Live protection remains.');
 const pendingMessages=e.store.list('message',{state:'pending'});if(pendingMessages.length!==(variant==='automatic-split-continuation'?0:1))throw Error('The owner result responsibility was lost.');
 const automaticResults=e.store.list('automatic-result',{state:'pending'});if(automaticResults.length!==(variant==='automatic-split-continuation'?1:0))throw Error('Automatic manager responsibility differs.');
 const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
 for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?{$bytes:Buffer.from(value).toString('base64')}:value])));
 const payload={schema,tables};process.stdout.write(JSON.stringify({scenario:{at,variant,memoir,owner,member,sibling,siblingOwner,siblingContext,contextLabel,outside,reader,delivery,packing,reference,gate,newPage,cycles,readChecks,own,input,queued,launch,structural,writerSessions,writerHandoffs,assignmentSource,reviewer,reviewerSessions,reviewerHandoffs,reviews,packets,verdicts,expectedRefusals,writerPlans,writerChecks,publication,pendingMessages,automaticResults,automaticChildren},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:teaching.length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
