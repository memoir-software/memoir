/** Run only against the immutable released source. Positive source rows are
 * produced by public Engine operations; SQL below reads the final cells only. */
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant='simple']=process.argv.slice(1);
const variants=['simple','repeated','handoff','edit-after','write-after','discard','conflict-recovery','multipage','list-lines','unchanged-other','source-handles','child-links','late-founding','noop-after'];
if(!variants.includes(variant))throw Error('Unknown rebase-history variant.');
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const at='2026-11-01T04:00:00.000Z';let tick=0,sequence=0;
const e=new Engine(database,()=>new Date(Date.parse(at)+tick++*1000).toISOString()),teaching=loadSystem();
const key=()=>`fictional-rebase-${++sequence}`,calls=[],cycles=[];
function call(operation,action){try{const result=action();calls.push({operation,result});return result;}catch(error){calls.push({operation,error:{code:error.code,message:error.message}});throw error;}}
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
 function review(c,w,summary,sources=[c.source]){const r=call('review',()=>e.review(w.token,summary,'Preserve supported facts and exact concurrent draft history.',sources,key()));c.reviews.push(r);return r;}
 function commit(c,w,r){c.publications.push(call('publish',()=>e.publish(w.token,r.token,key())));}
 function publish(c,w,summary,sources=[c.source]){commit(c,w,review(c,w,summary,sources));}
 function finish(c,w,saved){const input=saved?{item:c.itemNumbers[0],result:'saved',pages:[memoir.index]}:{item:c.itemNumbers[0],result:'not_saved',pages:[memoir.index],reason:'The proposed draft was explicitly discarded; no replacement fact was published.'};c.confirmations.push({session:w.session,input,result:call('batches.confirm',()=>e.batches.confirm(w.token,input,key()))});c.outcome=saved?'success':'unable';c.completion=saved?'Published the supported fictional delivery information. No reader-facing issue found.':'Discarded the draft and completed without publication. The earlier published knowledge remains unchanged.';call('tasks.finish',()=>e.tasks.finish(w.token,c.outcome,c.completion,key()));}
 const seed=begin('Remember the Orchard delivery orientation.','Deliveries use the east gate. The gate opens at nine. The gate closes at five. The Annex has red crates and closes at six.');
 const sw=start(seed);
 let annex,child,rivalChild;
 if(['multipage','unchanged-other'].includes(variant))annex=write(seed,sw,null,markdown('Annex',`The Annex has red crates.[^1]\n\nThe Annex closes at six.[^1]\n\n[^1]: ${seed.source}`)).page;
 write(seed,sw,memoir.index,markdown('Index',`${variant==='list-lines'?'- ':''}Deliveries use the east gate.[^1]${variant==='list-lines'?'\n- ':'\n\n'}The gate opens at nine.[^1]\n\nThe gate closes at five.[^1]${variant==='child-links'?'\n\n- East receiving details.\n- Opening-time details.':''}${annex?`\n\n[[${annex}]] describes the additional receiving area.`:''}\n\n[^1]: ${seed.source}`));
 publish(seed,sw,'Save initial delivery orientation');finish(seed,sw,true);
 const c=begin('Clarify the receiving location.','Deliveries use the east receiving gate. The Annex has blue crates.');let w=start(c);
 call('sourceRead',()=>e.sourceRead(w.token,seed.source));
 if(variant==='child-links')child=write(c,w,null,markdown('Receiving details',`Deliveries use the east receiving gate.[^1]\n\n[^1]: ${c.source}`)).page;
 if(variant==='source-handles')edit(c,w,memoir.index,undefined,[{old:`[^1]: ${seed.source}`,new:`[^1]: ${seed.source}`}]);
 edit(c,w,memoir.index,undefined,[variant==='list-lines'?{old:'- Deliveries use the east gate.[^1]',new:'- Deliveries use the east receiving gate.[^1]'}:{old:'east gate',new:'east receiving gate'}]);
 if(child)edit(c,w,memoir.index,undefined,[{old:'- East receiving details.',new:`- East receiving details.\n- [[${child}]] explains the receiving location.`}]);
 if(annex){prepare(w.token,annex);edit(c,w,annex,undefined,[{old:'red crates',new:'blue crates'}]);}
 if(variant==='handoff'){handoff(c,w,'The exact receiving-location drafts are held. Read the current pages and retained drafts before review.');w=start(c);call('sourceRead',()=>e.sourceRead(w.token,seed.source));}
 if(variant==='unchanged-other')review(c,w,'Inspect both drafts before competition',[seed.source,c.source]);
 // A normal concurrent writer changes other complete paragraphs.
 function competitor(label,changes,annexChanges){
  const rival=begin(label,label),other=start(rival);call('sourceRead',()=>e.sourceRead(other.token,seed.source));
  if(variant==='child-links')rivalChild=write(rival,other,null,markdown('Opening details',`The gate opens at ten.[^1]\n\n[^1]: ${rival.source}`)).page;
  edit(rival,other,memoir.index,undefined,changes);
  if(rivalChild)edit(rival,other,memoir.index,undefined,[{old:'- Opening-time details.',new:`- Opening-time details.\n- [[${rivalChild}]] explains the opening-time notice.`}]);
  if(annexChanges){prepare(other.token,annex);edit(rival,other,annex,undefined,annexChanges);}
  publish(rival,other,label,[seed.source,rival.source]);finish(rival,other,true);return rival;
 }
 const rival=competitor('Confirm a later opening time.',variant==='conflict-recovery'?[{old:'east gate',new:'eastern gate'}]:[{old:'nine.',new:'ten.'}],variant==='multipage'?[{old:'six.',new:'seven.'}]:undefined);
 prepare(w.token,memoir.index);if(annex)prepare(w.token,annex);call('sourceRead',()=>e.sourceRead(w.token,rival.source));
 call('draftRead',()=>e.draftRead(w.token,memoir.index));if(annex)call('draftRead',()=>e.draftRead(w.token,annex));
 const sources=[seed.source,c.source,rival.source];
 let r;
 if(variant==='conflict-recovery'){
  let failed=false;try{review(c,w,'Review conflicting location edits',sources);}catch(error){failed=true;c.expectedRefusals=[{code:error.code,message:error.message}];}
  if(!failed)throw Error('Conflicting paragraph unexpectedly rebased.');
  revert(c,w,memoir.index);edit(c,w,memoir.index,undefined,[{old:'eastern gate',new:'east receiving gate'}]);
  r=review(c,w,'Reconcile the location explicitly',sources);
  if(r.rebased?.pages.length)throw Error('Explicit conflict recovery unexpectedly rebased.');
 }else{
  r=review(c,w,'Rebase the unchanged receiving paragraph',sources);
  if(r.rebased?.pages.length!==(variant==='multipage'?2:1))throw Error('Control did not actually rebase every expected draft.');
 }
 if(variant==='repeated'){
  const rival2=competitor('Confirm a later closing time.',[{old:'five.',new:'six.'}]);sources.push(rival2.source);
  prepare(w.token,memoir.index);call('sourceRead',()=>e.sourceRead(w.token,rival2.source));
  let stale=false;try{commit(c,w,r);}catch(error){stale=true;c.expectedRefusals=[{code:error.code,message:error.message}];}
  if(!stale)throw Error('Old review unexpectedly published after another base change.');
  r=review(c,w,'Rebase again after further competition',sources);if(r.rebased?.pages.length!==1)throw Error('Second review did not rebase.');
 }else if(variant==='edit-after'||variant==='noop-after'){
  edit(c,w,memoir.index,r.candidate[0].revision,[{old:'east receiving gate',new:variant==='noop-after'?'east receiving gate':'east goods receiving gate'}]);
  r=review(c,w,'Review an edit after successful rebase',sources);
 }else if(variant==='write-after'){
  write(c,w,memoir.index,markdown('Index',`Deliveries use the east goods receiving gate.[^1]\n\nThe gate opens at ten.[^1]\n\nThe gate closes at five.[^1]\n\n[^1]: ${seed.source}`));
  r=review(c,w,'Review a whole write after rebase',sources);
 }else if(variant==='discard'){
  revert(c,w,memoir.index);finish(c,w,false);
 }
 if(variant!=='discard'){commit(c,w,r);finish(c,w,true);}
 if(e.store.list('task').some(t=>!['finished','failed','stopped'].includes(t.state)))throw Error('Unfinished task remains.');
 if(e.store.list('message',{state:'pending'}).length)throw Error('Unexpected pending intake.');
 const lateSibling=variant==='late-founding'?call('found',()=>e.found('Fictional late unrelated orchard','late-unrelated-founding')):undefined;
 const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
 for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?{$bytes:Buffer.from(value).toString('base64')}:value])));
 const payload={schema,tables};
 process.stdout.write(JSON.stringify({scenario:{at,variant,memoir,owner,member,sibling,siblingOwner,siblingContext,contextLabel,outside,annex,child,rivalChild,lateSibling,cycles},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:teaching.length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
