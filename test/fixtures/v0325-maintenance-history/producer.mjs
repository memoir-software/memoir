/** Authentic old producer only: Engine/loadSystem APIs create every positive
 * history. SQL at the end reads cells; it never writes or repairs the history. */
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant='post-completion-growth']=process.argv.slice(1);
const variants=['post-completion-growth','repeat-two','repeat-seven','fixed-clock','window-inclusive','window-excluded','shrink-before-dispatch','growth-before-dispatch','growth-after-dispatch','finish-growth-repair','two-targets','skip-protected','pending-first','pending-second','append-before-dispatch','append-after-dispatch','bounded-warning','structural-warning'];
if(!variants.includes(variant))throw Error('Unknown maintenance-history variant.');
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const {proseLength}=await import(pathToFileURL(join(root,'src/pages.ts')));
const at='2026-11-01T00:00:00.000Z';let clock=Date.parse(at),sequence=0;
const e=new Engine(database,()=>new Date(clock).toISOString()),teaching=loadSystem();
const key=()=>`fictional-maintenance-history-${++sequence}`,calls=[],cycles=[],lifetimes=[],expectedRefusals=[];
function call(operation,action){try{const result=action();calls.push({operation,result});return result;}catch(error){calls.push({operation,error:{code:error.code,message:error.message}});throw error;}}
function prepare(token,page){for(const required of e.preparationStatus(token,page))if(!required.delivered){const result=call('read',()=>e.read(token,required.id));if(result.status!=='delivered')throw Error(`Withheld ${required.id}`);}}
const markdown=(title,body)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
try{
 e.installSystem(teaching);
 const memoir=call('found',()=>e.found('Fictional maintenance Orchard','found-orchard'));
 const owner=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard owner',true));
 const member=call('createAccount',()=>e.createAccount(memoir.memoir,'Fictional orchard member'));
 call('fund',()=>e.fund(memoir.memoir,10000,'orchard-fund'));
 const sibling=call('found',()=>e.found('Fictional unrelated pottery','found-pottery'));
 const siblingOwner=call('createAccount',()=>e.createAccount(sibling.memoir,'Fictional pottery owner',true));
 call('fund',()=>e.fund(sibling.memoir,23,'pottery-fund'));
 const siblingContext=call('contexts.open',()=>e.contexts.open(siblingOwner.token,'c-sibctx'));prepare(siblingContext.token,siblingContext.entry);prepare(siblingContext.token,sibling.index);
 const contextLabel='c-growth',outside=call('contexts.open',()=>e.contexts.open(member.token,contextLabel));prepare(outside.token,outside.entry);prepare(outside.token,memoir.index);
 function begin(text){
  call('unsent.source',()=>e.unsent.source(outside.token,memoir.memoir,{title:'Fictional receiving-practice testimony',content:text},key()));
  const itemNumbers=[call('unsent.add',()=>e.unsent.add(outside.token,memoir.memoir,{kind:'memory',text,pages:[memoir.index]},key())).item];
  const sent=call('unsent.send',()=>e.unsent.send(outside.token,memoir.memoir,key())),batch=sent.batches[0].batch,launch=call('tasks.launchBatch',()=>e.tasks.launchBatch(batch,1000,key()));
  const c={itemNumbers,sent,batch,launch,sessions:[],handoffs:[],reviews:[],publications:[],confirmations:[],drafts:[],edits:[],reverts:[],source:e.store.get(batch).data.sources[0]};cycles.push(c);return c;
 }
 function start(c){const w=call('tasks.start',()=>e.tasks.start(c.launch.task,`maintenance-memory-${cycles.length}`,key()));c.sessions.push(w);prepare(w.token,w.entry);for(const p of w.required)prepare(w.token,p);prepare(w.token,memoir.index);call('batches.read',()=>e.batches.read(w.token));call('sourceRead',()=>e.sourceRead(w.token,c.source));return w;}
 function allSources(token){for(const source of cycles.map(c=>c.source))call('sourceRead',()=>e.sourceRead(token,source));return cycles.map(c=>c.source);}
 function write(c,w,page,text){const input={page,text},result=call('draft',()=>e.draft(w.token,page,text,key()));c.drafts.push({session:w.session,input,result});return result;}
 function publish(c,w){const r=call('review',()=>e.review(w.token,'Preserve receiving knowledge','Retain exact source qualifications and useful canonical navigation.',allSources(w.token),key()));c.reviews.push(r);const p=call('publish',()=>e.publish(w.token,r.token,key(),r.warnings?.map(w=>w.id)??[]));c.publications.push(p);return p;}
 function finish(c,w,pages){const input={item:c.itemNumbers[0],result:'saved',pages};c.confirmations.push({session:w.session,input,result:call('batches.confirm',()=>e.batches.confirm(w.token,input,key()))});c.outcome='success';c.completion='Saved the supported fictional receiving knowledge. No reader-facing problem found.';call('tasks.finish',()=>e.tasks.finish(w.token,c.outcome,c.completion,key()));}
 const seed=begin('Receiving uses the east gate; packing uses red crates. Numbered observations record repeated instances of those same fictional practices.');
 const sw=start(seed),note=`\n\n[^seed]: ${seed.source}`;
 const delivery=write(seed,sw,null,markdown('Delivery','Receiving uses the east gate.[^seed]'+note)).page;
 const packing=write(seed,sw,null,markdown('Packing','Packing uses red crates.[^seed]'+note)).page;
 const reference=variant==='skip-protected'?write(seed,sw,null,markdown('Reference','Receiving observations preserve their source qualifications.[^seed]'+note)).page:undefined;
 write(seed,sw,memoir.index,markdown('Index',`The Orchard coordinates receiving and packing.[^seed]\n\n[[${delivery}]] explains receiving.\n\n[[${packing}]] explains packing.`+(reference?`\n\n[[${reference}]] explains source-qualified observations.`:'')+note));publish(seed,sw);finish(seed,sw,[memoir.index,delivery,packing]);
 const baseBodies=new Map([[delivery,e.store.get(delivery).data.body],[packing,e.store.get(packing).data.body]]),children=new Map([[delivery,[]],[packing,[]]]);
 if(reference){baseBodies.set(reference,e.store.get(reference).data.body);children.set(reference,[]);}
 const summary=page=>baseBodies.get(page)+(children.get(page).length?'\n\n'+children.get(page).map((p,n)=>`[[${p}]] preserves the recorded practice group ${n+1}.`).join('\n\n'):'');
 function ordinary(page,label,length,earlier){
  const text='The receiving crew checks each east-gate delivery against its recorded local instructions and retains the original source qualification. The packing crew checks its red crates in the same fictional practice.';
  const c=begin(`${label}: ${text}`),w=start(c);prepare(w.token,page);
  const paragraph=`${label}: ${text}`;
  const added=Array.from({length:4},(_,n)=>Array.from({length},(_,i)=>`Observation ${n+1}.${i+1}: ${paragraph}`).join('\n\n'));
  const decorated=['bounded-warning','structural-warning'].includes(variant)&&label.startsWith('Receiving cycle')?added.map(chunk=>chunk.split('\n\n').map((paragraph,i)=>paragraph+(i%2?'[^seed]':'[^growth]')).join('\n\n')):added;
  const chunks=[...(earlier?.chunks??[]),...decorated],chunkSources=[...(earlier?.chunkSources??[]),...added.map(()=>c.source)];
  const body=earlier?summary(page)+'\n\n'+chunks.map((chunk,n)=>chunk+`[^growth${n}]`).join('\n\n')+'\n\n'+chunkSources.map((source,n)=>`[^growth${n}]: ${source}`).join('\n'):summary(page)+'\n\n'+chunks.join('\n\n')+`[^growth]\n\n[^growth]: ${c.source}`;
  write(c,w,page,markdown(e.store.get(page).data.title,body));publish(c,w);finish(c,w,[page]);return {cycle:c,chunks,chunkSources,body,prose:proseLength(body)};
 }
 function readSnapshot(token,version,page){let result=call('reviewPage',()=>e.reviewPage(token,version,page));if(result.status==='withheld'){for(const missing of result.missing)readSnapshot(token,version,missing.id);result=call('reviewPage',()=>e.reviewPage(token,version,page));}if(!['delivered','already_delivered'].includes(result.status))throw Error('Snapshot delivery failed.');}
 function launch(page,growth){
  const pending=structuredClone(e.store.list('maintenance',{memoir:memoir.memoir,state:'pending'})),dispatchTarget=structuredClone(e.store.get(page).data),dispatchAt=new Date(clock).toISOString();
  const launched=call('launchAutomaticReorganization',()=>e.launchAutomaticReorganization(memoir.memoir,1000,key()));
  const task=e.store.get(launched.task),maintenance=structuredClone(e.store.get(task.data.maintenance));if(maintenance.data.page!==page)throw Error('Unexpected dispatcher target.');
  const lifetime={number:lifetimes.length+1,target:page,growth,launch:launched,maintenance,dispatchAt,dispatchTarget,pendingAtDispatch:pending,assignment:task.data.assignment,required:task.data.required,writerSessions:[],reviewerSessions:[],stages:[]};lifetimes.push(lifetime);return lifetime;
 }
 function startWriter(l){const w=call('tasks.start',()=>e.tasks.start(l.launch.task,`maintenance-writer-${l.number}-${l.writerSessions.length+1}`,key()));l.writerSessions.push(w);prepare(w.token,w.entry);for(const p of w.required)prepare(w.token,p);prepare(w.token,l.target);allSources(w.token);return w;}
 function stage(l,w,growth,label){
  prepare(w.token,l.target);allSources(w.token);
  const plan=`${label}: preserve source-qualified receiving and packing knowledge in discoverable groups.`,checks={original:'Read the current published target and original source testimony.',preservation:'Preserve each repeated observation and its source qualification.',connections:'Retain the target, all canonical children and useful ordinary explanations.'};
  call('tasks.scratchpad',()=>e.tasks.scratchpad(w.token,plan,key()));call('reorganizationCheck',()=>e.reorganizationCheck(w.token,checks,key()));
  const protection=call('reorganizationProtect',()=>e.reorganizationProtect(w.token,[l.target],false,key()));
  const s={number:l.stages.length+1,plan,checks,protection,writerSession:w.session,drafts:[],reviewerSessions:[],packets:[]};l.stages.push(s);
  function draft(page,text){const result=call('draft',()=>e.draft(w.token,page,text,key()));s.drafts.push({session:w.session,page,text,result});return result;}
  for(let n=0;n<growth.chunks.length;n++)children.get(l.target).push(draft(null,markdown(`Practice ${l.number}.${s.number}.${n+1}`,(variant==='structural-warning'?growth.chunks[n].replace(/\[\^(?:growth|seed)\]/g,''):growth.chunks[n])+`[^growth]\n\n[^growth]: ${growth.chunkSources[n]}`)).page);
  draft(l.target,markdown(e.store.get(l.target).data.title,summary(l.target)));
  s.review=call('review',()=>e.review(w.token,label,'Keep every supported observation and its source qualification while reducing the target.',allSources(w.token),key()));
  const rw=call('tasks.start',()=>e.tasks.start(s.review.reviewers[0],`maintenance-reviewer-${l.number}-${s.number}`,key()));s.reviewerSessions.push(rw);l.reviewerSessions.push(rw);prepare(rw.token,rw.entry);for(const p of rw.required)prepare(rw.token,p);allSources(rw.token);
  const packet=call('reviewStage',()=>e.reviewStage(rw.token));s.packets.push(packet);for(const version of ['old','proposed'])for(const page of packet.readingRequired[version])readSnapshot(rw.token,version,page);
  s.verdict=call('reviewVerdict',()=>e.reviewVerdict(rw.token,s.review.token,true,checks,key()));call('tasks.finish',()=>e.tasks.finish(rw.token,'success','Checked original facts and exact proposed organization against their retained sources.',key()));
  s.publication=call('publish',()=>e.publish(w.token,s.review.token,key(),s.review.warnings?.map(v=>v.id)??[]));s.publishedTarget=structuredClone(e.store.get(l.target).data);return s;
 }
 function complete(l,w){l.finishTarget=structuredClone(e.store.get(l.target).data);l.finishAt=new Date(clock).toISOString();call('tasks.finish',()=>e.tasks.finish(w.token,'success','Reduced the assigned target with independent source review and retained every source-qualified observation. No reader-facing problem found.',key()));l.finalMaintenance=structuredClone(e.store.get(l.maintenance.id));l.result=structuredClone(e.store.get('automatic-result:'+l.launch.task));}
 const count=['skip-protected','pending-first'].includes(variant)?0:variant==='repeat-seven'?7:variant==='fixed-clock'?3:['repeat-two','window-inclusive','window-excluded'].includes(variant)?2:1;
 for(let n=0;n<count;n++){
  if(n){clock=Date.parse(at)+(variant==='fixed-clock'?0:variant==='window-inclusive'?30*86400000:variant==='window-excluded'?30*86400000+1:n*86400000);}
  let growth=ordinary(delivery,`Receiving cycle ${n+1}`,9);if(growth.prose<=8000)throw Error('Growth did not create size work.');
  if(variant==='shrink-before-dispatch')growth=ordinary(delivery,'Supported concise rendering before dispatch',2);
  if(variant==='growth-before-dispatch'||variant==='append-before-dispatch'||variant==='bounded-warning')growth=ordinary(delivery,'Further observations while pending',10,variant==='append-before-dispatch'?growth:undefined);
  const l=launch(delivery,growth);
  if(variant==='growth-after-dispatch'||variant==='append-after-dispatch')growth=ordinary(delivery,'Further observations after dispatch before protection',10,variant==='append-after-dispatch'?growth:undefined);
  const w=startWriter(l);stage(l,w,growth,'Organize the current target');
  if(variant==='finish-growth-repair'){
   growth=ordinary(delivery,'Later growth between publication and completion',5);l.betweenPublicationAndFinish=growth;prepare(w.token,delivery);
   try{call('tasks.finish.oversized',()=>e.tasks.finish(w.token,'success','This attempted completion must refuse the newly oversized target.',key()));throw Error('Expected size refusal.');}catch(error){if(error.code!=='reorganization_target_size')throw error;expectedRefusals.push({operation:'tasks.finish.oversized',code:error.code,message:error.message});}
   stage(l,w,growth,'Repair the target before actual completion');
  }
  complete(l,w);
 }
 if(variant==='two-targets'){
  const a=ordinary(delivery,'Receiving next cycle',9),b=ordinary(packing,'Packing concurrent pending cycle',9);
  const first=launch(delivery,a),fw=startWriter(first);stage(first,fw,a,'Finish earliest receiving duty');complete(first,fw);
  const second=launch(packing,b),sw=startWriter(second);stage(second,sw,b,'Finish later packing duty');complete(second,sw);
 }
 if(variant==='skip-protected'){
  const a=ordinary(delivery,'Delivery first pending',9),b=ordinary(packing,'Packing second pending',9),c=ordinary(reference,'Reference third pending',9);
  const first=launch(delivery,a),fw=startWriter(first);prepare(fw.token,packing);
  call('tasks.scratchpad',()=>e.tasks.scratchpad(fw.token,'Inspect packing as necessary surrounding context before completing delivery.',key()));
  call('reorganizationCheck',()=>e.reorganizationCheck(fw.token,{original:'Read original sources.',preservation:'Retain supported knowledge.',connections:'Inspect relevant surrounding packing context.'},key()));
  first.surroundingProtection=call('reorganizationProtect',()=>e.reorganizationProtect(fw.token,[packing],false,key()));
  const free=launch(reference,c),rw=startWriter(free);stage(free,rw,c,'Finish free reference while packing is protected');complete(free,rw);
  stage(first,fw,a,'Finish delivery and release surrounding protection');complete(first,fw);
  const held=launch(packing,b),pw=startWriter(held);stage(held,pw,b,'Finish now-free packing');complete(held,pw);
 }
 const pendingGrowth=['pending-first','pending-second'].includes(variant)?ordinary(delivery,'Pending undischarged size duty',9):undefined;
 const laterGrowth=variant==='post-completion-growth'?ordinary(delivery,'Ordinary later growth',5):undefined;
 if(laterGrowth&&(laterGrowth.prose<=4000||laterGrowth.prose>8000))throw Error('Later growth must be4001–8000.');
 const reader=call('contexts.open',()=>e.contexts.open(member.token,'c-reader'));prepare(reader.token,reader.entry);prepare(reader.token,memoir.index);prepare(reader.token,delivery);
 if(e.store.list('task').some(t=>t.state!=='finished'))throw Error('Unfinished task remains.');if(e.store.list('freeze',{state:'active'}).length)throw Error('Active protection remains.');if(!pendingGrowth&&e.store.list('maintenance').some(t=>t.state!=='finished'))throw Error('Unfinished maintenance remains.');
 const automaticResults=structuredClone(e.store.list('automatic-result',{state:'pending'}));if(automaticResults.length!==lifetimes.length)throw Error('Automatic responsibilities lost.');
 const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
 for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?{$bytes:Buffer.from(value).toString('base64')}:value])));
 const payload={schema,tables};process.stdout.write(JSON.stringify({scenario:{at,variant,memoir,owner,member,sibling,siblingOwner,siblingContext,contextLabel,outside,reader,delivery,packing,reference,cycles,lifetimes,laterGrowth,pendingGrowth,expectedRefusals,automaticResults},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:teaching.length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
