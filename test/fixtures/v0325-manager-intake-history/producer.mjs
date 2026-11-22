/** Append authentic manager work to a separately bound released producer.
 * Both phases use the SAME unchanged af668edc Engine and SQLite file. No SQL
 * writes manufacture positive evidence; the final SQL queries only export it. */
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant='attention',baseDriver]=process.argv.slice(1);
const variants=['attention','mixed','handled-volume','paged-inbox','late-arrival','two-cycles','handoff','fixed-clock','automatic-success','automatic-inspected','automatic-mixed','required-private','reread','owner-recipient','automatic-late-result'];
if(!variants.includes(variant)||!baseDriver)throw Error('Unknown manager-intake variant or missing bound base driver.');
const automatic=variant.startsWith('automatic'),baseVariant=variant==='owner-recipient'?'requirement':automatic?'repeat-two':['mixed','handoff','reread'].includes(variant)?'mixed-items':['handled-volume','paged-inbox'].includes(variant)?'unchanged-handled':'unchanged-attention';
const originalBaseDriver=readFileSync(baseDriver,'utf8');let executedBaseDriver=originalBaseDriver;
if(variant==='automatic-late-result'){
 const marker="const w=startWriter(l);stage(l,w,growth,'Organize the current target');";
 if(executedBaseDriver.split(marker).length!==2)throw Error('Original maintenance orchestration boundary changed.');
 executedBaseDriver=executedBaseDriver.replace('const key=()', 'let earlyManager;\nconst key=()').replace(marker,`const w=startWriter(l);
  if(n===0){
   const input={allowance:1000},result=call('manager.launch',()=>e.manager.launch(memoir.memoir,input,key()));if(!result.task)throw Error('Expected maintenance-driven manager.');
   const manager=call('tasks.start',()=>e.tasks.start(result.task,'manager-before-automatic-finish',key()));prepare(manager.token,manager.entry);for(const page of manager.required)prepare(manager.token,page);prepare(manager.token,memoir.index);
   earlyManager={input,launch:result,initialTask:structuredClone(e.store.get(result.task)),initialCycle:structuredClone(e.store.get('cycle:'+result.task)),sessions:[manager],inboxes:[],reads:[],conclusions:[],inspections:[],handoffs:[]};
   earlyManager.completion='Considered the fixed interval while automatic work was still running. Its later result belongs to later management.';
   earlyManager.finish=call('tasks.finish',()=>e.tasks.finish(manager.token,'success',earlyManager.completion,key()));earlyManager.finalTask=structuredClone(e.store.get(result.task));earlyManager.finalCycle=structuredClone(e.store.get('cycle:'+result.task));
  }
  stage(l,w,growth,'Organize the current target');`).replace('scenario:{at,variant,memoir,','scenario:{earlyManager,at,variant,memoir,');
}
writeFileSync(join(dirname(baseDriver),'executed-base-producer.mjs'),executedBaseDriver,{flag:'wx',mode:0o600});
const base=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',executedBaseDriver,root,database,baseVariant],{cwd:root,maxBuffer:128*1024*1024,timeout:120000,encoding:'utf8'}));
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
let clock=Date.parse('2026-11-10T00:00:00.000Z'),sequence=0;
const e=new Engine(database,()=>new Date(variant==='fixed-clock'?clock:clock++).toISOString()),calls=[...base.trajectory.calls],managerCycles=base.scenario.earlyManager?[base.scenario.earlyManager]:[],reportCycles=[],refusals=[];
const key=()=>`fictional-manager-intake-${++sequence}`;
function call(operation,action){try{const result=action();calls.push({operation,result});return result;}catch(error){calls.push({operation,error:{code:error.code,message:error.message}});throw error;}}
function refused(operation,code,action){try{action();throw Error('Expected '+code);}catch(error){if(error.code!==code)throw error;const refusal={operation,code,message:error.message};refusals.push(refusal);calls.push({operation,error:{code,message:error.message}});}}
function prepare(token,page){for(const p of e.preparationStatus(token,page))if(!p.delivered){const result=call('read',()=>e.read(token,p.id));if(result.status!=='delivered')throw Error('Required read withheld.');}}
const s=base.scenario,scope=s.memoir.memoir;
function report(items){
 const outside=call('contexts.open',()=>e.contexts.open(s.member.token,`manager-report-${reportCycles.length+1}`));prepare(outside.token,outside.entry);prepare(outside.token,s.memoir.index);
 for(const [n,item] of items.entries())call('unsent.add',()=>e.unsent.add(outside.token,scope,{kind:'report',text:`Fictional observation ${reportCycles.length+1}.${n+1}: ${item.text}`,pages:[s.memoir.index]},key()));
 const sent=call('unsent.send',()=>e.unsent.send(outside.token,scope,key())),batch=sent.batches[0].batch,launch=call('tasks.launchBatch',()=>e.tasks.launchBatch(batch,1000,key()));
 const w=call('tasks.start',()=>e.tasks.start(launch.task,`manager-report-writer-${reportCycles.length+1}`,key()));prepare(w.token,w.entry);for(const p of w.required)prepare(w.token,p);prepare(w.token,s.memoir.index);const read=call('batches.read',()=>e.batches.read(w.token)),reads=[read];let part=read;while(part.nextOffset!==null){part=call('batches.read',()=>e.batches.read(w.token,part.nextOffset,8000,read.version));reads.push(part);}
 const data=e.store.get(batch).data,confirmations=[];
 for(const [n,item] of data.items.entries()){const input={item:item.item,result:'unchanged',pages:[s.memoir.index],reason:'The report supplies no new supported factual correction.',outcome:{disposition:items[n].attention?'attention':'handled',text:items[n].text}};confirmations.push({input,result:call('batches.confirm',()=>e.batches.confirm(w.token,input,key()))});}
 call('tasks.finish',()=>e.tasks.finish(w.token,'success','Investigated each fictional report and retained its handling and managerial concern.',key()));
 const value={outside,sent,batch,launch,sessions:[w],read,reads,confirmations};reportCycles.push(value);return value;
}
function launch(){
 const input={allowance:1000,...(variant==='required-private'?{required:[s.memoir.index,e.store.get(s.memoir.manager).data.index,'sys_manager']}: {})},result=call('manager.launch',()=>e.manager.launch(scope,input,key()));if(!result.task)throw Error('Expected eligible manager: '+JSON.stringify(result));
 const task=e.store.get(result.task),cycle=structuredClone(e.store.get('cycle:'+result.task));
 const m={input,launch:result,initialTask:structuredClone(task),initialCycle:cycle,sessions:[],inboxes:[],reads:[],conclusions:[],inspections:[],handoffs:[]};managerCycles.push(m);return m;
}
function start(m){const w=call('tasks.start',()=>e.tasks.start(m.launch.task,`manager-${managerCycles.length}-${m.sessions.length+1}`,key()));m.sessions.push(w);prepare(w.token,w.entry);for(const p of w.required)prepare(w.token,p);prepare(w.token,s.memoir.index);return w;}
function receive(m,w,{onlyFirst=false}={}){
 let after;do{const input={...(after?{after}:{}),limit:variant==='paged-inbox'?7:50},result=call('manager.inbox',()=>e.manager.inbox(w.token,input));m.inboxes.push({session:w.session,input,result});after=result.next;if(onlyFirst)break;}while(after);
 for(const id of m.initialCycle.data.incoming){const message=e.store.get(id);if(!message.data.replyRequired)continue;const result=call('manager.read',()=>e.manager.read(w.token,id));m.reads.push({session:w.session,message:id,result});const text='Considered this exact concern in its fixed intake. No supported editorial policy change is established by this scripted check.';m.conclusions.push({session:w.session,message:id,text,result:call('manager.conclude',()=>e.manager.conclude(w.token,id,text,key()))});if(variant==='reread')m.reads.push({session:w.session,message:id,result:call('manager.read',()=>e.manager.read(w.token,id))});}
}
function finish(m,w){m.completion='Considered the fixed incoming information and existing automatic results. No new editorial change or provider work was commissioned.';m.finish=call('tasks.finish',()=>e.tasks.finish(w.token,'success',m.completion,key()));m.finalTask=structuredClone(e.store.get(m.launch.task));m.finalCycle=structuredClone(e.store.get('cycle:'+m.launch.task));}
try{
 if(['handled-volume','paged-inbox'].includes(variant))report(Array.from({length:variant==='paged-inbox'?54:29},(_,n)=>({text:`Fictional handled observation ${n+1}: existing receiving facts remain supported.`})));
 if(['automatic-mixed','owner-recipient'].includes(variant))report([{text:'Please consider the long-term receiving organization.',attention:true},{text:'The ordinary receiving route remains understandable.'}]);
 const first=launch();let w=start(first);
 if(variant==='late-arrival'){
  const later=report([{text:'A later structural concern belongs to the next manager cohort.',attention:true},{text:'A later handled observation remains pending for the next cohort.'}]);
  first.lateReport=later;const pending=e.store.list('message',{state:'pending'}).find(m=>m.data.task===later.launch.task);if(!pending)throw Error('Missing later message.');refused('manager.read.later','outside_manager_cutoff',()=>e.manager.read(w.token,pending.id));
 }
 if(variant==='automatic-inspected')for(const r of e.store.list('automatic-result',{parent:first.launch.task})){const result=call('tasks.inspectResult',()=>e.tasks.inspectResult(w.token,r.data.task));first.inspections.push({session:w.session,task:r.data.task,result});}
 if(variant==='handoff'){
  const input={limit:1},result=call('manager.inbox',()=>e.manager.inbox(w.token,input));first.inboxes.push({session:w.session,input,result});
  const message=first.initialCycle.data.incoming.find(id=>e.store.get(id).data.replyRequired);first.reads.push({session:w.session,message,result:call('manager.read',()=>e.manager.read(w.token,message))});
  const text='The manager retains its original fixed cohort across this handoff. The next actual context must receive and conclude that same intake.';
  call('tasks.scratchpad',()=>e.tasks.scratchpad(w.token,text,key()));first.handoffs.push({session:w.session,text,result:call('tasks.handoff',()=>e.tasks.handoff(w.token,text,key()))});w=start(first);
 }
 receive(first,w);finish(first,w);
 if(['late-arrival','two-cycles'].includes(variant)){
  clock+=86400000;
  if(variant==='two-cycles')report([{text:'A newly arrived concern makes the second manager cycle independently eligible.',attention:true}]);
  const second=launch(),next=start(second);receive(second,next);finish(second,next);
 }
 if(e.store.list('task').some(t=>t.state!=='finished'))throw Error('Unfinished task remains.');
 const messages=structuredClone(e.store.list('message',{memoir:scope})),automaticResults=structuredClone(e.store.list('automatic-result',{memoir:scope})),maintenance=structuredClone(e.store.list('maintenance',{memoir:scope}));
 const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
 for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,v instanceof Uint8Array?{$bytes:Buffer.from(v).toString('base64')}:v])));
 const payload={schema,tables};process.stdout.write(JSON.stringify({scenario:{...s,at:'2026-11-10T00:00:00.000Z',variant,baseVariant,baseDigest:base.digest,baseTrajectoryDigest:base.trajectory.digest,baseExecution:{composed:executedBaseDriver!==originalBaseDriver,digest:createHash('sha256').update(executedBaseDriver).digest('hex')},managerCycles,reportCycles,messages,automaticResults,maintenance,refusals},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:loadSystem().length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
