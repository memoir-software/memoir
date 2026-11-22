/** Positive histories use only unchanged released Engine/loadSystem APIs.
 * Final SQL reads cells for inert fixtures; it never writes producer state. */
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant='changed-handled']=process.argv.slice(1);
const variants=['changed-handled','unchanged-handled','unchanged-attention','changed-attention','mixed-items','reconfirmed','reconfirmed-fixed-clock','handoff-draft','handoff-published','publication-cycles','rebase','shared-send-source','unchanged-unable','outcome-matching'];
if(!variants.includes(variant))throw Error('Unknown report-history variant.');
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const at='2026-11-01T06:00:00.000Z';let tick=0,sequence=0,frozenTime;
const e=new Engine(database,()=>frozenTime??new Date(Date.parse(at)+tick++*1000).toISOString()),teaching=loadSystem();
const key=()=>`fictional-report-history-${++sequence}`,calls=[],cycles=[];
function call(operation,action){try{const result=action();calls.push({operation,result});return result;}catch(error){calls.push({operation,error:{code:error.code,message:error.message}});throw error;}}
function prepare(token,page){for(const required of e.preparationStatus(token,page))if(!required.delivered){const result=call('read',()=>e.read(token,required.id));if(result.status!=='delivered')throw Error(`Withheld ${required.id}`);}}
const markdown=(title,body)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
try{
 e.installSystem(teaching);
 const memoir=call('found',()=>e.found('Fictional report Orchard','found-orchard'));
 const owner=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard owner',true));
 const member=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard member'));
 call('fund',()=>e.fund(memoir.memoir,2000,'orchard-fund'));
 const sibling=call('found',()=>e.found('Fictional unrelated pottery','found-pottery'));
 const siblingOwner=call('createAccount',()=>e.createAccount(sibling.memoir,'Fictional pottery owner',true));
 call('fund',()=>e.fund(sibling.memoir,23,'pottery-fund'));
 const siblingContext=call('contexts.open',()=>e.contexts.open(siblingOwner.token,'c-sibctx'));prepare(siblingContext.token,siblingContext.entry);prepare(siblingContext.token,sibling.index);
 const contextLabel='c-report',outside=call('contexts.open',()=>e.contexts.open(member.token,contextLabel));prepare(outside.token,outside.entry);prepare(outside.token,memoir.index);
 function admit(batch,sent){
  const value=e.store.get(batch).data,launch=call('tasks.launchBatch',()=>e.tasks.launchBatch(batch,1000,key()));
  const c={kind:value.kind,itemNumbers:value.items.map(i=>i.item),sent,batch,launch,sessions:[],handoffs:[],reviews:[],publications:[],confirmations:[],drafts:[],edits:[],reverts:[],source:value.sources[0],sources:value.sources};cycles.push(c);return c;
 }
 function begin(kind,items,notice){
  if(notice)call('unsent.source',()=>e.unsent.source(outside.token,memoir.memoir,{title:'Fictional Orchard receiving notice, November 1 2026',content:notice},key()));
  for(const text of items)call('unsent.add',()=>e.unsent.add(outside.token,memoir.memoir,{kind,text,pages:[memoir.index]},key()));
  const sent=call('unsent.send',()=>e.unsent.send(outside.token,memoir.memoir,key()));return admit(sent.batches.find(b=>b.kind===kind).batch,sent);
 }
 function start(c){const w=call('tasks.start',()=>e.tasks.start(c.launch.task,`report-run-${cycles.length}-${c.sessions.length+1}`,key()));c.sessions.push(w);prepare(w.token,w.entry);for(const p of w.required)prepare(w.token,p);prepare(w.token,memoir.index);call('batches.read',()=>e.batches.read(w.token));for(const source of c.sources)call('sourceRead',()=>e.sourceRead(w.token,source));return w;}
 function write(c,w,page,text){const input={page,text},result=call('draft',()=>e.draft(w.token,page,text,key()));c.drafts.push({session:w.session,input,result});return result;}
 function edit(c,w,page,edits){const input={page,edits},result=call('draftEdit',()=>e.draftEdit(w.token,page,undefined,edits,key()));c.edits.push({session:w.session,input,result});return result;}
 function handoff(c,w,text){call('tasks.scratchpad',()=>e.tasks.scratchpad(w.token,text,key()));c.handoffs.push(call('tasks.handoff',()=>e.tasks.handoff(w.token,text,key())));return start(c);}
 function publish(c,w,summary){const sources=[...new Set(cycles.flatMap(c=>c.sources))];for(const source of sources)call('sourceRead',()=>e.sourceRead(w.token,source));const review=call('review',()=>e.review(w.token,summary,'Preserve source-qualified receiving facts and the exact repair history.',sources,key()));c.reviews.push(review);c.publications.push(call('publish',()=>e.publish(w.token,review.token,key())));}
 function confirm(c,w,input){c.confirmations.push({session:w.session,input,result:call('batches.confirm',()=>e.batches.confirm(w.token,input,key()))});}
 function finish(c,w,outcome='success'){c.outcome=outcome;c.completion=c.kind==='report'?'Investigated every report and preserved the exact findings and outstanding managerial concerns.':'Saved the supported fictional receiving facts. No reader-facing issue found.';call('tasks.finish',()=>e.tasks.finish(w.token,outcome,c.completion,key()));}
 const seed=begin('memory',['Remember the original Orchard delivery facts.'],'Orchard receives deliveries at the east gate. The gate opens at nine. Packing uses red crates.');
 const sw=start(seed),seedBody=`The fictional Orchard notice says deliveries use the east gate and the gate opens at nine.[^1]\n\nPacking uses red crates.[^1]\n\n[^1]: ${seed.source}`;
 const secondPage=variant==='outcome-matching'?write(seed,sw,null,markdown('Crates',`Packing uses red crates.[^1]\n\n[^1]: ${seed.source}`)).page:undefined;
 write(seed,sw,memoir.index,markdown('Index',seedBody+(secondPage?`\n\n[[${secondPage}]] explains crate preparation.`:'')));publish(seed,sw,'Retain initial receiving facts');confirm(seed,sw,{item:seed.itemNumbers[0],result:'saved',pages:[memoir.index]});finish(seed,sw);
 const multi=variant==='mixed-items',sourceFree=variant.startsWith('unchanged-');
 let c,sharedMemory;
 if(variant==='shared-send-source'){
  call('unsent.source',()=>e.unsent.source(outside.token,memoir.memoir,{title:'Fictional shared receiving correction',content:'The east gate opens at ten. The receiving label remains Orchard.'},key()));
  call('unsent.add',()=>e.unsent.add(outside.token,memoir.memoir,{kind:'memory',text:'Retain the new opening-time notice.',pages:[memoir.index]},key()));
  call('unsent.add',()=>e.unsent.add(outside.token,memoir.memoir,{kind:'report',text:'The opening-time statement needs reconciliation with the attached correction.',pages:[memoir.index]},key()));
  const sent=call('unsent.send',()=>e.unsent.send(outside.token,memoir.memoir,key()));sharedMemory=admit(sent.batches.find(b=>b.kind==='memory').batch,sent);c=admit(sent.batches.find(b=>b.kind==='report').batch,sent);
  const mw=start(sharedMemory);edit(sharedMemory,mw,memoir.index,[{old:'opens at nine',new:'opens at ten'}]);publish(sharedMemory,mw,'Record the corrected opening time');confirm(sharedMemory,mw,{item:sharedMemory.itemNumbers[0],result:'saved',pages:[memoir.index]});finish(sharedMemory,mw);
 }else c=begin('report',multi?['The opening-time wording needs repair.','Please redesign receiving into a separate branch.','Does the existing crate statement remain supported?']:['Please investigate the receiving statement and its qualifications.'],sourceFree?undefined:'The east gate opens at ten. The west gate is only a proposal, and the existing red-crate practice is unchanged.');
 let w=start(c);call('sourceRead',()=>e.sourceRead(w.token,seed.source));
 const changes=!sourceFree&&variant!=='shared-send-source';
 if(changes){
  edit(c,w,memoir.index,[{old:'opens at nine',new:'opens at ten'}]);
  if(variant==='handoff-draft'){w=handoff(c,w,'An unpublished exact-passage correction is retained. Read its current base and original evidence, then review the complete candidate.');call('sourceRead',()=>e.sourceRead(w.token,seed.source));call('draftRead',()=>e.draftRead(w.token,memoir.index));}
  if(variant==='rebase'){
   const other=begin('memory',['Record a distinct later receiving detail.'],'The fictional receiving desk records each arrival.');const ow=start(other);edit(other,ow,memoir.index,[{old:'Packing uses red crates.',new:'Packing uses red crates. The receiving desk records each arrival.'}]);publish(other,ow,'Add a disjoint receiving detail');confirm(other,ow,{item:other.itemNumbers[0],result:'saved',pages:[memoir.index]});finish(other,ow);prepare(w.token,memoir.index);
  }
  publish(c,w,'Repair the source-qualified opening time');
  if(['handoff-published','publication-cycles','outcome-matching'].includes(variant)){w=handoff(c,w,'The opening-time repair is published. Continue the same report and retain its eventual manager outcome.');call('sourceRead',()=>e.sourceRead(w.token,seed.source));}
  if(variant==='publication-cycles'){edit(c,w,memoir.index,[{old:'The fictional Orchard notice says',new:'The source-qualified fictional Orchard notice says'}]);publish(c,w,'Clarify attribution in the continued report');}
 }
 const changed={item:c.itemNumbers[0],result:'changed',pages:[memoir.index],outcome:{disposition:variant==='changed-attention'?'attention':'handled',text:variant==='changed-attention'?'Corrected the opening time. Please consider whether receiving needs a separate branch.':'Corrected the opening time while preserving the recorded location and crate practice.'}};
 const unchanged={item:c.itemNumbers[0],result:'unchanged',pages:[memoir.index],reason:variant==='shared-send-source'?'The earlier memory task already made the supported correction.':'The report supplies no supported change to the current receiving facts.',outcome:{disposition:variant==='unchanged-attention'?'attention':'handled',text:variant==='unchanged-attention'?'No factual repair is justified. Please investigate whether a structural receiving redesign is useful.':'Investigated the report and found the current receiving facts already supported.'}};
 if(variant==='outcome-matching'){
  prepare(w.token,secondPage);
  confirm(c,w,{...changed,pages:[memoir.index,secondPage],outcome:{disposition:'handled',text:'The first assessment verified the root repair and relied on the unchanged crate page.'}});
  edit(c,w,secondPage,[{old:'Packing uses red crates.',new:'Packing uses red receiving crates.'}]);publish(c,w,'Clarify the supported crate wording');
  confirm(c,w,{...changed,pages:[secondPage,memoir.index],outcome:{disposition:'attention',text:'The final assessment retains both repairs and asks the manager to consider their longer-term organization.'}});
 }else if(variant.startsWith('reconfirmed')){
  if(variant==='reconfirmed-fixed-clock')frozenTime=new Date(Date.parse(at)+tick++*1000).toISOString();
  confirm(c,w,{...changed,outcome:{disposition:'handled',text:'The first assessment regarded the wording repair as complete.'}});
  confirm(c,w,{...changed,outcome:{disposition:'attention',text:'The revised assessment found a structural question for the manager.'}});
  confirm(c,w,{...changed,outcome:{disposition:'handled',text:'After checking scope, the final assessment found no remaining managerial action.'}});
  frozenTime=undefined;
 }else confirm(c,w,changes?changed:unchanged);
 if(multi){
  confirm(c,w,{item:c.itemNumbers[1],result:'unchanged',pages:[memoir.index],reason:'A report scribe cannot redesign the branch.',outcome:{disposition:'attention',text:'Please investigate a receiving branch redesign; this report scribe made no structural change.'}});
  confirm(c,w,{item:c.itemNumbers[2],result:'unchanged',reason:'The source still supports red crates.',outcome:{disposition:'handled',text:'Checked the crate concern against its original source; no correction was needed.'}});
 }
 finish(c,w,variant==='unchanged-unable'?'unable':'success');
 const reader=call('contexts.open',()=>e.contexts.open(member.token,'c-reader'));prepare(reader.token,reader.entry);prepare(reader.token,memoir.index);
 if(e.store.list('task').some(t=>t.state!=='finished'))throw Error('Unfinished task remains.');
 const pendingOutcomes=e.store.list('message',{state:'pending'});if(pendingOutcomes.length!==c.itemNumbers.length||pendingOutcomes.some(m=>m.data.kind!=='outcome'))throw Error('Exact manager outcome count differs.');
 const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
 for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?{$bytes:Buffer.from(value).toString('base64')}:value])));
 const payload={schema,tables};process.stdout.write(JSON.stringify({scenario:{at,variant,memoir,owner,member,sibling,siblingOwner,siblingContext,contextLabel,outside,reader,secondPage,cycles,report:c,sharedMemory,pendingOutcomes},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:teaching.length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
