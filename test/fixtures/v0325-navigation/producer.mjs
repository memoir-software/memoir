/** Only unmodified released Engine/loadSystem APIs create positive input rows.
 * SQL at the end reads final cells; it never manufactures producer history. */
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant='sibling-door']=process.argv.slice(1);
const variants=['sibling-door','ancestor-doors','self-door','repeated-doors','canonical-door','requirement','requirement-chain','handoff','dependency-change','rebase','discard','remove-navigation','named-requirement-write','removed-requirement','reordered-requirements','duplicate-context','reviewer-reuse','writer-branch-read'];
if(!variants.includes(variant))throw Error('Unknown navigation-history variant.');
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const at='2026-11-01T05:00:00.000Z';let tick=0,sequence=0;
const e=new Engine(database,()=>new Date(Date.parse(at)+tick++*1000).toISOString()),teaching=loadSystem();
const key=()=>`fictional-navigation-${++sequence}`,calls=[],cycles=[],readChecks=[];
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
 const withRequirements=['requirement','requirement-chain','dependency-change','rebase','named-requirement-write','removed-requirement','reordered-requirements','duplicate-context','reviewer-reuse','writer-branch-read'].includes(variant);let commission;const commissions=[];
 function commissionRequirements(requirements,chain=false){
 const own=call('contexts.open',()=>e.contexts.open(owner.token,`c-ownr${commissions.length}x`));prepare(own.token,own.entry);prepare(own.token,memoir.index);prepare(own.token,'sys_owner');
 const input={role:'reorganization',assignment:`Set Delivery's ordered additional context to ${JSON.stringify(requirements.map(id=>e.store.get(id).data.title))}.${chain?' Make Packing require Reference too.':''} Preserve every current page, canonical parent and factual statement.`,required:[memoir.index],sources:cycles.map(c=>c.source)};
 const queued=call('manager.queueLaunch',()=>e.manager.queueLaunch(own.token,input,key()));
 let duplicateContext;
 if(variant==='duplicate-context'){duplicateContext=call('contexts.open',()=>e.contexts.open(owner.token,'c-dupctx'));prepare(duplicateContext.token,duplicateContext.entry);prepare(duplicateContext.token,memoir.index);prepare(duplicateContext.token,'sys_owner');}
 const duplicate=call('manager.queueLaunch',()=>e.manager.queueLaunch(duplicateContext?.token??own.token,input,key()));
 if(duplicate.launch!==queued.launch||!duplicate.existing)throw Error('Pending duplicate was not recognized.');
 const launch=call('manager.admitLaunch',()=>e.manager.admitLaunch(memoir.memoir,'reorganization',1000,key()));
 const structural=call('tasks.start',()=>e.tasks.start(launch.task,`owner-requirement-writer-${commissions.length}`,key()));prepare(structural.token,structural.entry);for(const page of structural.required)prepare(structural.token,page);
 for(const page of [reference,packing,delivery,gate])prepare(structural.token,page);
 const assignmentSource=e.store.get(launch.task).data.assignmentSource;
 for(const source of [...cycles.map(c=>c.source),assignmentSource])call('sourceRead',()=>e.sourceRead(structural.token,source));
 call('tasks.scratchpad',()=>e.tasks.scratchpad(structural.token,'Preserve every page and source; commission only the named local requirement edges, then obtain independent review.',key()));
 const checks={original:'Read every published page and exact commissioning assignment.',preservation:'Preserve all factual statements, sources and canonical parents.',connections:'Require Packing before Delivery as the owner expressly commissioned.'};
 call('reorganizationCheck',()=>e.reorganizationCheck(structural.token,checks,key()));
 call('reorganizationProtect',()=>e.reorganizationProtect(structural.token,chain?[delivery,packing]:[delivery],false,key()));
 if(chain)call('draft',()=>e.draft(structural.token,packing,markdown('Packing','Packing uses red crates.[^1]'+note,[reference]),key()));
 call('draft',()=>e.draft(structural.token,delivery,markdown('Delivery',e.store.get(delivery).data.body,requirements),key()));
 const writerBranchRead=variant==='writer-branch-read'?call('read',()=>e.read(structural.token,delivery)):undefined;
 if(writerBranchRead&&writerBranchRead.status!=='delivered')throw Error('Expected structural branch delivery.');
 call('reorganizationCheck',()=>e.reorganizationCheck(structural.token,checks,key()));
 const r=call('review',()=>e.review(structural.token,'Preserve owner-authorized preparation','Retain every existing page, parent and fact while requiring the commissioned context.',[...cycles.map(c=>c.source),assignmentSource],key()));
 if(r.reviewers.length!==1)throw Error('Expected independent reviewer.');
 const reviewer=call('tasks.start',()=>e.tasks.start(r.reviewers[0],`owner-requirement-reviewer-${commissions.length}`,key()));prepare(reviewer.token,reviewer.entry);for(const page of reviewer.required)prepare(reviewer.token,page);
 function readSnapshot(token,version,page){let result=call('reviewPage',()=>e.reviewPage(token,version,page));if(result.status==='withheld'){for(const missing of result.missing)readSnapshot(token,version,missing.id);result=call('reviewPage',()=>e.reviewPage(token,version,page));}if(!['delivered','already_delivered'].includes(result.status))throw Error('Snapshot delivery failed.');}
 const packet=call('reviewStage',()=>e.reviewStage(reviewer.token));for(const version of ['old','proposed'])for(const page of packet[version])readSnapshot(reviewer.token,version,page.id);
 for(const source of [...cycles.map(c=>c.source),assignmentSource])call('sourceRead',()=>e.sourceRead(reviewer.token,source));
 const reviewerReuse=variant==='reviewer-reuse'?[call('reviewPage',()=>e.reviewPage(reviewer.token,'old',delivery)),call('reviewPage',()=>e.reviewPage(reviewer.token,'proposed',memoir.index))]:[];
 if(reviewerReuse.length&&(reviewerReuse[0].status!=='delivered'||reviewerReuse[1].status!=='already_delivered'))throw Error('Expected full changed-page repeat and unchanged cross-view omission.');
 const verdict=call('reviewVerdict',()=>e.reviewVerdict(reviewer.token,r.token,true,checks,key()));
 call('tasks.finish',()=>e.tasks.finish(reviewer.token,'success','Verified all original knowledge and the exact owner-commissioned preparation change.',key()));
 const publication=call('publish',()=>e.publish(structural.token,r.token,key()));
 call('tasks.finish',()=>e.tasks.finish(structural.token,'success','Applied the owner-commissioned preparation requirement and preserved every fact, source and canonical parent.',key()));
 const result={own,input,queued,duplicate,duplicateContext,launch,structural,assignmentSource,review:r,reviewer,reviewerReuse,writerBranchRead,verdict,publication};commissions.push(result);return result;
 }
 if(withRequirements)commission=commissionRequirements(variant==='reordered-requirements'?[packing,reference]:[packing],variant==='requirement-chain');
 const c=begin('Receiving and packing share useful context. Delivery uses the east receiving gate; opening stays nine. Packing uses red crates and the receiving labels.');let w=start(c);
 call('sourceRead',()=>e.sourceRead(w.token,seed.source));
 for(const page of [reference,packing,delivery,gate])prepare(w.token,page);

 let target=delivery,changes=[];
 if(withRequirements)changes.push({old:'east gate',new:'east receiving gate'});
 if(variant==='ancestor-doors'){target=gate;changes.push({old:'Gate staff check each delivery.[^1]',new:`Gate staff check each delivery.[^1]\n\n→ [[${delivery}]] describes receiving.\n\n→ [[${memoir.index}]] introduces the Orchard.`});}
 else if(variant==='self-door')changes.push({old:'It opens at nine.[^1]',new:`It opens at nine.[^1]\n\n→ [[${delivery}]] returns to this receiving overview.`});
 else if(variant==='canonical-door'){target=memoir.index;changes.push({old:`[[delivery]] describes receiving.`,new:`[[delivery]] describes receiving.\n\n→ [[${delivery}]] is also useful when planning arrivals.`});}
 else if(['sibling-door','repeated-doors','handoff','discard','remove-navigation'].includes(variant))changes.push({old:'It opens at nine.[^1]',new:`It opens at nine.[^1]\n\n→ [[${packing}]] explains crate preparation.${variant==='repeated-doors'?`\n\n→ [[${packing}]] also helps with packing checks.`:''}`});

 if(variant==='named-requirement-write')write(c,w,delivery,markdown('Delivery',e.store.get(delivery).data.body.replace('east gate','east receiving gate'),['packing']));
 else edit(c,w,target,changes);
 if(variant==='handoff'){
  call('tasks.scratchpad',()=>e.tasks.scratchpad(w.token,'Keep the held local door and published canonical ancestry.',key()));
  c.handoffs.push(call('tasks.handoff',()=>e.tasks.handoff(w.token,'Read current pages and the held Delivery draft before review.',key())));
  w=start(c);call('sourceRead',()=>e.sourceRead(w.token,seed.source));for(const page of [reference,packing,delivery,gate])prepare(w.token,page);call('draftRead',()=>e.draftRead(w.token,delivery));
 }
 if(variant==='discard'){
  const r=review(c,w);c.reverts.push({session:w.session,page:delivery,result:call('revertDraft',()=>e.revertDraft(w.token,delivery,key()))});finish(c,w,[delivery],false);
 }else{
  let r=review(c,w);
  if(['dependency-change','rebase'].includes(variant)){
   const rival=begin(variant==='rebase'?'The delivery gate now opens at ten.':'Packing now uses blue crates.'),other=start(rival);call('sourceRead',()=>e.sourceRead(other.token,seed.source));
   const rivalTarget=variant==='rebase'?delivery:packing;prepare(other.token,rivalTarget);edit(rival,other,rivalTarget,[variant==='rebase'?{old:'nine.',new:'ten.'}:{old:'red crates',new:'blue crates'}]);
   // The unchanged old producer knows neither the candidate nor its new references.
   commit(rival,other,review(rival,other));finish(rival,other,[rivalTarget]);
   for(const page of [reference,packing,delivery,gate])prepare(w.token,page);call('sourceRead',()=>e.sourceRead(w.token,rival.source));call('draftRead',()=>e.draftRead(w.token,delivery));
   let refused=false;try{commit(c,w,r);}catch(error){refused=true;c.expectedRefusals=[{code:error.code,message:error.message}];}if(!refused)throw Error('Stale review unexpectedly committed.');
   r=review(c,w);if(variant==='rebase'&&r.rebased?.pages.length!==1)throw Error('Expected authentic review rebase.');
  }
  commit(c,w,r);finish(c,w,[target]);
 }
 if(variant==='remove-navigation'){
  const removal=begin('The delivery overview now stands alone; remove the additional packing route while retaining both pages.'),rw=start(removal);for(const source of cycles.map(c=>c.source))call('sourceRead',()=>e.sourceRead(rw.token,source));for(const page of [reference,packing,delivery,gate])prepare(rw.token,page);
  const held=call('read',()=>e.read(rw.token,delivery));
  write(removal,rw,delivery,markdown('Delivery',`Deliveries use the east gate.[^1]\n\nIt opens at nine.[^1]\n\n[[${gate}]] explains the gate checks.`+note));
  commit(removal,rw,review(removal,rw));finish(removal,rw,[delivery]);
 }
 if(variant==='removed-requirement')commissionRequirements([]);
 if(variant==='reordered-requirements')commissionRequirements([reference,packing]);
 const reader=call('contexts.open',()=>e.contexts.open(member.token,'c-observe'));prepare(reader.token,reader.entry);prepare(reader.token,memoir.index);
 readChecks.push({page:delivery,result:call('read',()=>e.read(reader.token,delivery))});prepare(reader.token,delivery);readChecks.push({page:gate,result:call('read',()=>e.read(reader.token,gate))});
 if(e.store.list('task').some(t=>t.state!=='finished'))throw Error('Unfinished task remains.');
 const pendingMessages=e.store.list('message',{state:'pending'});if(pendingMessages.length!==commissions.length)throw Error('Unexpected pending intake.');
 const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
 for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?{$bytes:Buffer.from(value).toString('base64')}:value])));
 const payload={schema,tables};process.stdout.write(JSON.stringify({scenario:{at,variant,memoir,owner,member,sibling,siblingOwner,siblingContext,contextLabel,outside,reader,delivery,packing,reference,gate,cycles,readChecks,commission,commissions,pendingMessages},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:teaching.length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
