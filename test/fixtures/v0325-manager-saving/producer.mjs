/** Normal private saving through unchanged released APIs. SQL only reads cells.
 * Diagnostic backups and the completed corpus share one original producer life. */
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {backup} from 'node:sqlite';
const [root,database,variant='two-saves',baseDriver]=process.argv.slice(1);
if(variant!=='two-saves'||!baseDriver)throw Error('Unknown saving variant or missing base driver.');
const baseVariant='unchanged-attention',executedBaseDriver=readFileSync(baseDriver,'utf8');
writeFileSync(join(dirname(baseDriver),'executed-base-producer.mjs'),executedBaseDriver,{flag:'wx',mode:0o600});
const base=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',executedBaseDriver,root,database,baseVariant],{cwd:root,maxBuffer:128*1024*1024,timeout:120000,encoding:'utf8'}));
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
let clock=Date.parse('2026-11-10T00:00:00.000Z'),sequence=0;
const e=new Engine(database,()=>new Date(clock++).toISOString()),s=base.scenario,calls=[...base.trajectory.calls],saves=[],refusals=[],diagnostics=[];
const key=()=>`fictional-manager-saving-${++sequence}`;
function call(operation,action){try{const result=action();calls.push({operation,result});return result;}catch(error){calls.push({operation,error:{code:error.code,message:error.message}});throw error;}}
function refused(operation,code,action){try{action();throw Error('Expected '+code);}catch(error){if(error.code!==code)throw error;const r={operation,code,message:error.message};refusals.push(r);calls.push({operation,error:{code,message:error.message}});}}
function prepare(token,page){for(const p of e.preparationStatus(token,page))if(!p.delivered){const result=call('read',()=>e.read(token,p.id));if(result.status!=='delivered')throw Error('Required read withheld: '+p.id);}}
const markdown=(title,body)=>`---\nrequires: []\n---\n# ${title}\n\n${body}\n`;
function payload(){const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};for(const t of schema.filter(r=>r.type==='table'))tables[t.name]=e.store.db.prepare(`SELECT * FROM "${t.name}" ORDER BY rowid`).all().map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,v instanceof Uint8Array?{$bytes:Buffer.from(v).toString('base64')}:v])));return {schema,tables};}
let managerCycle,manager,privatePage;
function result(diagnostic=false){const p=payload();return {scenario:{...s,at:'2026-11-10T00:00:00.000Z',variant,baseVariant,baseDigest:base.digest,baseTrajectoryDigest:base.trajectory.digest,baseExecution:{composed:false,digest:createHash('sha256').update(executedBaseDriver).digest('hex')},managerCycles:managerCycle?[managerCycle]:[],saves,privatePage,managerIndex:e.store.get(s.memoir.manager).data.index,refusals,diagnostics,messages:structuredClone(e.store.list('message')),diagnostic},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:loadSystem().length},payload:p,digest:digest(p),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}};}
async function checkpoint(name){const file=join(dirname(database),name+'.sqlite');await backup(e.store.db,file);const r=result(true);writeFileSync(join(dirname(database),name+'.json'),JSON.stringify(r),{flag:'wx',mode:0o600});diagnostics.push({name,digest:r.digest});}
function barrier(stage,code){for(const operation of ['handoff','finish'])refused(`tasks.${operation}.${stage}`,code,()=>operation==='handoff'?e.tasks.handoff(manager.token,'Continue only after required saving and receipt.',key()):e.tasks.finish(manager.token,'success','Cannot end before required private saving.',key()));}
function startManager(){const w=call('tasks.start',()=>e.tasks.start(managerCycle.launch.task,`saving-manager-${managerCycle.sessions.length+1}`,key()));managerCycle.sessions.push(w);prepare(w.token,w.entry);for(const p of w.required)prepare(w.token,p);prepare(w.token,s.memoir.index);prepare(w.token,e.store.get(s.memoir.manager).data.index);return w;}
try{
 const input={allowance:1000},launch=call('manager.launch',()=>e.manager.launch(s.memoir.memoir,input,key()));if(!launch.task)throw Error('No qualifying manager task.');
 managerCycle={input,launch,initialTask:structuredClone(e.store.get(launch.task)),initialCycle:structuredClone(e.store.get('cycle:'+launch.task)),sessions:[],handoffs:[],inboxes:[],reads:[],conclusions:[],inspections:[]};manager=startManager();
 const inbox=call('manager.inbox',()=>e.manager.inbox(manager.token,{limit:50}));managerCycle.inboxes.push({session:manager.session,input:{limit:50},result:inbox});
 for(const id of managerCycle.initialCycle.data.incoming){const m=e.store.get(id);if(!m.data.replyRequired)continue;managerCycle.reads.push({session:manager.session,message:id,result:call('manager.read',()=>e.manager.read(manager.token,id))});const text='The source supports the receiving facts; one concern alone does not establish a need for a new branch. Retain the question and watch for repeated reader difficulty.';managerCycle.conclusions.push({session:manager.session,message:id,text,result:call('manager.conclude',()=>e.manager.conclude(manager.token,id,text,key()))});}
 for(let n=0;n<2;n++){
  const managerIndex=e.store.get(s.memoir.manager).data.index;
  const text=n===0?'I reviewed the receiving concern. One report does not establish a need for a new branch. I will watch for repeated reader difficulty before changing the organization.':'I reconsidered the receiving concern after reading my earlier judgment. I still lack repeated reader evidence, so I retain the earlier observation and the condition for reconsidering it.';
  const source=call('unsent.source',()=>e.unsent.source(manager.token,s.memoir.manager,{title:`Fictional manager observation ${n+1}`,content:text},key()));
  const item=call('unsent.add',()=>e.unsent.add(manager.token,s.memoir.manager,{kind:'memory',text,pages:[managerIndex]},key())).item;
  if(n===0){barrier('unsent','manager_saving_unsent');await checkpoint('unsent');}
  const sent=call('unsent.sendNow',()=>e.unsent.sendNow(manager.token,key())),batch=sent.batches.find(b=>b.kind==='memory').batch;
  const save={number:n+1,parentSession:manager.session,source,item,sent,batch,sources:structuredClone(e.store.get(batch).data.sources),launch:null,sessions:[],reviews:[],publications:[],confirmations:[],drafts:[]};saves.push(save);
  if(n===0){barrier('unfinished','manager_saving_unfinished');await checkpoint('unfinished');}
  save.launch=call('tasks.launchBatch',()=>e.tasks.launchBatch(batch,1000,key()));
  const w=call('tasks.start',()=>e.tasks.start(save.launch.task,`private-memory-${n+1}`,key()));save.sessions.push(w);prepare(w.token,w.entry);for(const p of w.required)prepare(w.token,p);prepare(w.token,managerIndex);
  save.read=call('batches.read',()=>e.batches.read(w.token));
  const sources=saves.flatMap(c=>c.sources);for(const id of sources)call('sourceRead',()=>e.sourceRead(w.token,id));
  function draft(page,text){const result=call('draft',()=>e.draft(w.token,page,text,key()));save.drafts.push({session:w.session,input:{page,text},result});return result;}
  if(n===0){privatePage=draft(null,markdown('Receiving judgment',`I reviewed the receiving concern. One report does not establish a need for a new branch. I will watch for repeated reader difficulty before changing the organization.[^observation]\n\n[^observation]: ${save.sources[0]}`)).page;draft(managerIndex,markdown('Index',`I track reader difficulties and the evidence that would change my judgment.\n\n[[${privatePage}]] keeps my receiving judgment and its reconsideration condition.`));}
  else{prepare(w.token,privatePage);draft(privatePage,markdown('Receiving judgment',e.store.get(privatePage).data.body+`\n\nI reconsidered the concern after reading this earlier judgment. I still lack repeated reader evidence, so the earlier observation and its reconsideration condition remain.[^reconsideration]\n\n[^reconsideration]: ${save.sources[0]}`));}
  const review=call('review',()=>e.review(w.token,'Retain private managerial understanding','Preserve the observations, uncertainty, prior judgment and condition for reconsideration.',sources,key()));save.reviews.push(review);save.publications.push(call('publish',()=>e.publish(w.token,review.token,key())));
  const confirmation={item,result:'saved',pages:[managerIndex,privatePage]};save.confirmations.push({session:w.session,input:confirmation,result:call('batches.confirm',()=>e.batches.confirm(w.token,confirmation,key()))});
  save.completion='Saved private managerial understanding, its uncertainty and reconsideration condition.';save.finish=call('tasks.finish',()=>e.tasks.finish(w.token,'success',save.completion,key()));save.finalTask=structuredClone(e.store.get(save.launch.task));
  if(n===0){barrier('unread','manager_saving_result_unread');await checkpoint('unread');}
  save.received=call('batches.held',()=>e.batches.held(manager.token,batch,read=>read()));save.finalBatch=structuredClone(e.store.get(batch));
  if(!save.finalBatch.data.received||save.received.progress!=='completed'||save.received.outcome!=='success')throw Error('Manager did not receive its successful save.');
  if(n===0){const handoff='The first private save is completed and received. Continue this manager task by reading the current private judgment and retaining any later reconsideration with its source.';call('tasks.scratchpad',()=>e.tasks.scratchpad(manager.token,handoff,key()));managerCycle.handoffs.push({session:manager.session,text:handoff,result:call('tasks.handoff',()=>e.tasks.handoff(manager.token,handoff,key()))});manager=startManager();prepare(manager.token,privatePage);}
 }
 managerCycle.completion='Received both private saving replies and retained the original fixed intake conclusions across a legitimate handoff.';managerCycle.finish=call('tasks.finish',()=>e.tasks.finish(manager.token,'success',managerCycle.completion,key()));managerCycle.finalTask=structuredClone(e.store.get(managerCycle.launch.task));managerCycle.finalCycle=structuredClone(e.store.get('cycle:'+managerCycle.launch.task));
 if(e.store.list('task').some(t=>t.state!=='finished'))throw Error('Unfinished task remains.');
 process.stdout.write(JSON.stringify(result()));
}catch(error){writeFileSync(join(dirname(database),'failure.json'),JSON.stringify({error:{code:error.code,message:error.message,stack:error.stack},...result(true)},null,2),{flag:'wx',mode:0o600});throw error;}finally{e.close();}
