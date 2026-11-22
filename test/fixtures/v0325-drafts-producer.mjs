/** Run only against the immutable released source. Positive source rows are
 * produced by public Engine operations; SQL below reads the final cells only. */
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant='edit-only']=process.argv.slice(1);
const variants=['edit-only','whitespace-edits','write-edit','edit-write','revert-new','revert-new-branch','revert-existing','revert-redraft','handoff-edit-revert','review-edit-handoff','publication-cycles'];
if(!variants.includes(variant))throw Error('Unknown draft-history variant.');
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const at='2026-11-01T04:00:00.000Z';let tick=0,sequence=0;
const e=new Engine(database,()=>new Date(Date.parse(at)+tick++*1000).toISOString()),teaching=loadSystem();
const key=()=>`fictional-draft-${++sequence}`,calls=[],cycles=[];
function call(operation,action){const result=action();calls.push({operation,result});return result;}
function prepare(token,page){for(const required of e.preparationStatus(token,page))if(!required.delivered){const result=call('read',()=>e.read(token,required.id));if(result.status!=='delivered')throw Error(`Withheld ${required.id}`);}}
const markdown=(title,body)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
try{
 e.installSystem(teaching);
 const memoir=call('found',()=>e.found('Fictional draft Orchard','found-orchard'));
 const owner=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard owner',true));
 const member=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard member'));
 call('fund',()=>e.fund(memoir.memoir,2000,'orchard-fund'));
 const sibling=call('found',()=>e.found('Fictional unrelated pottery','found-pottery'));
 const siblingOwner=call('createAccount',()=>e.createAccount(sibling.memoir,'Fictional pottery owner',true));
 call('fund',()=>e.fund(sibling.memoir,23,'pottery-fund'));
 const siblingContext=call('contexts.open',()=>e.contexts.open(siblingOwner.token,'c-sibctx'));prepare(siblingContext.token,siblingContext.entry);prepare(siblingContext.token,sibling.index);
 const contextLabel='c-draftx',outside=call('contexts.open',()=>e.contexts.open(member.token,contextLabel));prepare(outside.token,outside.entry);prepare(outside.token,memoir.index);
 function begin(text,notice){
  call('unsent.source',()=>e.unsent.source(outside.token,memoir.memoir,{title:'Fictional Orchard delivery notice, November 1 2026',content:notice},key()));
  const itemNumbers=[call('unsent.add',()=>e.unsent.add(outside.token,memoir.memoir,{kind:'memory',text,pages:[memoir.index]},key())).item];
  const sent=call('unsent.send',()=>e.unsent.send(outside.token,memoir.memoir,key())),batch=sent.batches[0].batch,launch=call('tasks.launchBatch',()=>e.tasks.launchBatch(batch,1000,key()));
  const c={itemNumbers,sent,batch,launch,sessions:[],handoffs:[],reviews:[],publications:[],confirmations:[],drafts:[],edits:[],reverts:[],source:e.store.get(batch).data.sources[0]};cycles.push(c);return c;
 }
 function start(c){const w=call('tasks.start',()=>e.tasks.start(c.launch.task,`draft-run-${cycles.length}-${c.sessions.length+1}`,key()));c.sessions.push(w);prepare(w.token,w.entry);for(const p of w.required)prepare(w.token,p);prepare(w.token,memoir.index);call('batches.read',()=>e.batches.read(w.token));call('sourceRead',()=>e.sourceRead(w.token,c.source));return w;}
 function write(c,w,page,text){const input={page,text};const result=call('draft',()=>e.draft(w.token,page,text,key()));c.drafts.push({session:w.session,input,result});return result;}
 function edit(c,w,page,revision,edits){const input={page,revision,edits};const result=call('draftEdit',()=>e.draftEdit(w.token,page,revision,edits,key()));c.edits.push({session:w.session,input,result});return result;}
 function revert(c,w,page){c.reverts.push({session:w.session,page,result:call('revertDraft',()=>e.revertDraft(w.token,page,key()))});}
 function handoff(c,w,text){call('tasks.scratchpad',()=>e.tasks.scratchpad(w.token,text,key()));c.handoffs.push(call('tasks.handoff',()=>e.tasks.handoff(w.token,text,key())));}
 function publish(c,w,summary,sources=[c.source]){const review=call('review',()=>e.review(w.token,summary,'Preserve the fictional supported delivery facts and exact draft history.',sources,key()));c.reviews.push(review);c.publications.push(call('publish',()=>e.publish(w.token,review.token,key())));}
 function finish(c,w,saved){const input=saved?{item:c.itemNumbers[0],result:'saved',pages:[memoir.index]}:{item:c.itemNumbers[0],result:'not_saved',pages:[memoir.index],reason:'The proposed draft was explicitly discarded; no replacement fact was published.'};c.confirmations.push({session:w.session,input,result:call('batches.confirm',()=>e.batches.confirm(w.token,input,key()))});c.outcome=saved?'success':'unable';c.completion=saved?'Published the supported fictional delivery information. No reader-facing issue found.':'Discarded the draft and completed without publication. The earlier published knowledge remains unchanged.';call('tasks.finish',()=>e.tasks.finish(w.token,c.outcome,c.completion,key()));}
 const seed=begin('Remember the original Orchard delivery time and location.','Orchard receives deliveries at the east gate. The gate opens at nine.');
 const sw=start(seed),seedBody=`The fictional Orchard notice says deliveries use the east gate and the gate opens at nine.${variant==='whitespace-edits'?'\tObservation pending.':''}[^1]\n\n[^1]: ${seed.source}`;
 write(seed,sw,memoir.index,markdown('Index',seedBody));publish(seed,sw,'Save initial delivery orientation');finish(seed,sw,true);
 const c=begin('Consider the revised delivery time and location.','The gate opens at ten, or at eleven if later confirmed. The proposed west gate is unconfirmed.');let w=start(c);
 call('sourceRead',()=>e.sourceRead(w.token,seed.source));
 const body=`The earlier fictional Orchard notice says deliveries use the east gate and the gate opens at nine.[^1]\n\nThe new notice says the gate opens at ten.[^2]\n\n[^1]: ${seed.source}\n[^2]: ${c.source}`;
 const base=e.store.get(memoir.index).data.revision;
 let orphan,orphanParent;
 if(variant==='edit-only'){
  // Raw full source IDs normalize to reader-facing handles in retained edit batches.
  const first=edit(c,w,memoir.index,base,[{old:`[^1]: ${seed.source}`,new:`[^1]: ${seed.source}\n\nThe new notice says the gate opens at ten.[^2]\n\n[^2]: ${c.source}`}]);
  edit(c,w,memoir.index,undefined,[{old:'The new notice says',new:'The later notice says'}]);
  edit(c,w,memoir.index,undefined,[{old:'The later notice says',new:'The later notice says'}]);
  edit(c,w,memoir.index,undefined,[{old:'The later notice says',new:'The later notice says'}]);
  publish(c,w,'Append revised gate opening',[seed.source,c.source]);finish(c,w,true);
 }else if(variant==='whitespace-edits'){
  edit(c,w,memoir.index,base,[{old:'\t',new:' '},{old:'Observation pending.',new:''}]);
  publish(c,w,'Remove a provisional formatting note',[seed.source,c.source]);finish(c,w,true);
 }else if(variant==='write-edit'){
  const first=write(c,w,memoir.index,markdown('Index',body));edit(c,w,memoir.index,first.revision,[{old:'The new notice says',new:'The later notice says'}]);publish(c,w,'Edit a full-written draft',[seed.source,c.source]);finish(c,w,true);
 }else if(variant==='edit-write'){
  edit(c,w,memoir.index,base,[{old:'east gate',new:'east receiving gate'}]);write(c,w,memoir.index,markdown('Index',body));publish(c,w,'Replace an earlier passage edit',[seed.source,c.source]);finish(c,w,true);
 }else if(variant==='revert-new'){
  orphan=write(c,w,null,markdown('Unpublished proposal',`The proposed west-gate arrangement is unconfirmed.[^1]\n\n[^1]: ${c.source}`)).page;
  call('draftRead',()=>e.draftRead(w.token,orphan));revert(c,w,orphan);finish(c,w,false);
 }else if(variant==='revert-new-branch'){
  orphan=write(c,w,null,markdown('Abandoned child proposal',`The west-gate arrangement is only proposed.[^1]\n\n[^1]: ${c.source}`)).page;
  orphanParent=write(c,w,null,markdown('Abandoned proposal branch',`This unconfirmed plan has further detail.\n\n[[${orphan}]] explains the proposed west-gate arrangement.`)).page;
  call('draftRead',()=>e.draftRead(w.token,orphanParent));call('draftRead',()=>e.draftRead(w.token,orphan));
  revert(c,w,orphanParent);revert(c,w,orphan);finish(c,w,false);
 }else if(variant==='revert-existing'){
  edit(c,w,memoir.index,base,[{old:'east gate',new:'west gate'}]);revert(c,w,memoir.index);finish(c,w,false);
 }else if(variant==='revert-redraft'){
  edit(c,w,memoir.index,base,[{old:'east gate',new:'west gate'}]);revert(c,w,memoir.index);
  edit(c,w,memoir.index,undefined,[{old:'east gate',new:'east receiving gate'}]);write(c,w,memoir.index,markdown('Index',body));publish(c,w,'Discard and rewrite the proposal',[seed.source,c.source]);finish(c,w,true);
 }else if(variant==='handoff-edit-revert'){
  edit(c,w,memoir.index,base,[{old:'east gate',new:'west gate'}]);handoff(c,w,'The west-gate edit is an unconfirmed proposal. Inspect it, reconsider it, and retain the original evidence.');
  w=start(c);call('sourceRead',()=>e.sourceRead(w.token,seed.source));call('draftRead',()=>e.draftRead(w.token,memoir.index));
  edit(c,w,memoir.index,undefined,[{old:'west gate',new:'proposed west gate'}]);revert(c,w,memoir.index);
  orphan=write(c,w,null,markdown('Abandoned successor proposal',`The west-gate change remains unconfirmed.[^1]\n\n[^1]: ${c.source}`)).page;
  handoff(c,w,'The existing-page edit was discarded. The remaining new-page proposal should be explicitly reverted, then close with no publication.');
  w=start(c);call('draftRead',()=>e.draftRead(w.token,orphan));revert(c,w,orphan);finish(c,w,false);
 }else if(variant==='review-edit-handoff'){
  write(c,w,memoir.index,markdown('Index',body));handoff(c,w,'The revised delivery note is drafted but unpublished. Review its complete candidate, then refine the wording before publishing.');
  w=start(c);call('sourceRead',()=>e.sourceRead(w.token,seed.source));
  c.reviews.push(call('review',()=>e.review(w.token,'Inspect continued draft','Read the retained draft through complete review, without separate draft_read.',[seed.source,c.source],key())));
  edit(c,w,memoir.index,undefined,[{old:'The new notice says',new:'The later notice says'}]);publish(c,w,'Refine after review delivery',[seed.source,c.source]);finish(c,w,true);
 }else if(variant==='publication-cycles'){
  write(c,w,memoir.index,markdown('Index',body));publish(c,w,'Publish the first delivery update',[seed.source,c.source]);handoff(c,w,'The opening-time notice is published. A successor can investigate the remaining wording without changing the earlier publication.');
  w=start(c);call('sourceRead',()=>e.sourceRead(w.token,seed.source));
  edit(c,w,memoir.index,undefined,[{old:'east gate',new:'west gate'}]);revert(c,w,memoir.index);
  edit(c,w,memoir.index,undefined,[{old:'The new notice says',new:'The later notice says'}]);publish(c,w,'Refine the supported second-cycle wording',[seed.source,c.source]);finish(c,w,true);
 }
 if(e.store.list('task').some(t=>!['finished','failed','stopped'].includes(t.state)))throw Error('Unfinished task remains.');
 if(e.store.list('message',{state:'pending'}).length)throw Error('Unexpected pending intake.');
 const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
 for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?{$bytes:Buffer.from(value).toString('base64')}:value])));
 const payload={schema,tables};
 process.stdout.write(JSON.stringify({scenario:{at,variant,memoir,owner,member,sibling,siblingOwner,siblingContext,contextLabel,outside,orphan,orphanParent,cycles},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:teaching.length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
