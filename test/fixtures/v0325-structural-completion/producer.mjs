/** Completed structural work created through the unchanged released Engine.
 * A bound maintenance driver creates ordinary history. Composition changes only
 * fictional API orchestration, never original source or positive SQLite rows. */
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant='automatic-before',baseDriver]=process.argv.slice(1);
const variants=['automatic-before','automatic-after-dispatch','automatic-after-start','automatic-handoff','automatic-repeat','automatic-mixed','automatic-later-growth','automatic-manager','automatic-published-handoff','owner-basic','owner-handoff','owner-checks','owner-duplicate'];
if(!variants.includes(variant)||!baseDriver)throw Error('Unknown structural completion variant or missing bound base driver.');
const owner=variant.startsWith('owner-'),published=variant==='automatic-published-handoff';
const baseVariant=['automatic-repeat','automatic-mixed'].includes(variant)?'repeat-two':owner||published||variant==='automatic-later-growth'?'post-completion-growth':'shrink-before-dispatch';
const originalBaseDriver=readFileSync(baseDriver,'utf8');let executedBaseDriver=originalBaseDriver;
function replace(before,after){if(executedBaseDriver.split(before).length!==2)throw Error('Original orchestration boundary changed: '+before.slice(0,80));executedBaseDriver=executedBaseDriver.replace(before,after);}
replace("const count=['skip-protected','pending-first'].includes(variant)?0:",`const count=${owner?'true':'false'}?0:['skip-protected','pending-first'].includes(variant)?0:`);
if(variant!=='automatic-later-growth')replace("const laterGrowth=variant==='post-completion-growth'?",'const laterGrowth=false?');
replace("if(variant==='shrink-before-dispatch')growth=ordinary(delivery,'Supported concise rendering before dispatch',2);",'');
const shrink="growth=ordinary(delivery,'Supported concise rendering by an ordinary writer',2);";
const before=['automatic-before','automatic-handoff','automatic-repeat','automatic-later-growth','automatic-manager'].includes(variant);
replace('const l=launch(delivery,growth);',`${before?shrink:variant==='automatic-mixed'?`if(n===0){${shrink}}`:''}\n  const l=launch(delivery,growth);${variant==='automatic-after-dispatch'?shrink:''}`);
replace("const w=startWriter(l);stage(l,w,growth,'Organize the current target');",`let w=startWriter(l);${variant==='automatic-after-start'?shrink+'prepare(w.token,delivery);':''}
  ${published||variant==='automatic-mixed'?`${published?'':'if(n!==0)'}stage(l,w,growth,'Organize the current target');`:''}
  l.noPublication=l.stages.length===0;
  ${['automatic-handoff','automatic-published-handoff'].includes(variant)?`const text='Continue the same assignment. The retained source-supported target is already small enough; verify current preparation before concluding.';call('tasks.scratchpad',()=>e.tasks.scratchpad(w.token,text,key()));l.handoffs=[{session:w.session,text,result:call('tasks.handoff',()=>e.tasks.handoff(w.token,text,key()))}];w=startWriter(l);`:''}`);
replace("'Reduced the assigned target with independent source review and retained every source-qualified observation. No reader-facing problem found.'","l.stages.length?'Reduced the assigned target with independent source review and retained every source-qualified observation. No reader-facing problem found.':'Verified the target had already been reduced by ordinary source-supported work; no structural publication was necessary. No reader-facing problem found.'");
writeFileSync(join(dirname(baseDriver),'executed-base-producer.mjs'),executedBaseDriver,{flag:'wx',mode:0o600});
const base=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',executedBaseDriver,root,database,baseVariant],{cwd:root,maxBuffer:128*1024*1024,timeout:120000,encoding:'utf8'}));
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
let clock=Date.parse('2026-11-10T00:00:00.000Z'),sequence=0;
const e=new Engine(database,()=>new Date(clock++).toISOString()),s=base.scenario,calls=[...base.trajectory.calls],commissions=[],managerCycles=[];
const key=()=>`fictional-structural-completion-${++sequence}`;
function call(operation,action){try{const result=action();calls.push({operation,result});return result;}catch(error){calls.push({operation,error:{code:error.code,message:error.message}});throw error;}}
function prepare(token,page){for(const p of e.preparationStatus(token,page))if(!p.delivered){const result=call('read',()=>e.read(token,p.id));if(result.status!=='delivered')throw Error('Required read withheld.');}}
try{
 if(owner){
  const own=call('contexts.open',()=>e.contexts.open(s.owner.token,'c-owncmp'));prepare(own.token,own.entry);prepare(own.token,s.memoir.index);prepare(own.token,'sys_owner');
  const input={role:'reorganization',assignment:'Inspect the existing Delivery and Packing organization against the recorded practices. Preserve the current organization if the source-supported pages already make both practices discoverable; report the actual result without inventing a change.',required:[s.memoir.index,s.delivery,s.packing],sources:s.cycles.map(c=>c.source)};
  const queued=call('manager.queueLaunch',()=>e.manager.queueLaunch(own.token,input,key()));let duplicate,duplicateContext;
  if(variant==='owner-duplicate'){duplicateContext=call('contexts.open',()=>e.contexts.open(s.owner.token,'c-ownnew'));prepare(duplicateContext.token,duplicateContext.entry);prepare(duplicateContext.token,s.memoir.index);prepare(duplicateContext.token,'sys_owner');duplicate=call('manager.queueLaunch',()=>e.manager.queueLaunch(duplicateContext.token,input,key()));if(duplicate.launch!==queued.launch||!duplicate.existing)throw Error('Expected pending launch reuse.');}
  const launch=call('manager.admitLaunch',()=>e.manager.admitLaunch(s.memoir.memoir,'reorganization',1000,key())),c={own,input,queued,duplicate,duplicateContext,launch,sessions:[],handoffs:[]};commissions.push(c);
  function start(){const w=call('tasks.start',()=>e.tasks.start(launch.task,`owner-completion-${c.sessions.length+1}`,key()));c.sessions.push(w);prepare(w.token,w.entry);for(const page of w.required)prepare(w.token,page);return w;}
  let w=start();c.assignmentSource=e.store.get(launch.task).data.assignmentSource;
  for(const source of [...s.cycles.map(c=>c.source),c.assignmentSource])call('sourceRead',()=>e.sourceRead(w.token,source));
  if(variant==='owner-checks'){c.plan='Compare the recorded practices and existing canonical navigation; keep them if no justified structural change is needed.';call('tasks.scratchpad',()=>e.tasks.scratchpad(w.token,c.plan,key()));c.checks={original:'Read the original receiving and packing source testimony.',preservation:'The current pages retain both practices and their qualifications.',connections:'The index already explains both canonical routes.'};call('reorganizationCheck',()=>e.reorganizationCheck(w.token,c.checks,key()));}
  if(variant==='owner-handoff'){const text='The original source-supported pages appear sufficient; the successor must inspect its own required pages before deciding whether to preserve the current organization.';call('tasks.scratchpad',()=>e.tasks.scratchpad(w.token,text,key()));c.handoffs.push({session:w.session,text,result:call('tasks.handoff',()=>e.tasks.handoff(w.token,text,key()))});w=start();for(const source of [...s.cycles.map(c=>c.source),c.assignmentSource])call('sourceRead',()=>e.sourceRead(w.token,source));}
  c.completion='Inspected the source-supported receiving and packing pages and preserved their existing useful organization. No structural change or reader-facing problem was found.';
  c.finish=call('tasks.finish',()=>e.tasks.finish(w.token,'success',c.completion,key()));c.finalTask=structuredClone(e.store.get(launch.task));c.result=structuredClone(e.store.list('message').find(m=>m.data.task===launch.task));
 }
 if(variant==='automatic-manager'){
  const input={allowance:1000},launch=call('manager.launch',()=>e.manager.launch(s.memoir.memoir,input,key()));if(!launch.task)throw Error('Expected activity-eligible manager.');
  const c={input,launch,initialTask:structuredClone(e.store.get(launch.task)),initialCycle:structuredClone(e.store.get('cycle:'+launch.task)),sessions:[],inboxes:[],reads:[],conclusions:[],inspections:[],handoffs:[]};managerCycles.push(c);
  const w=call('tasks.start',()=>e.tasks.start(launch.task,'manager-completion-results',key()));c.sessions.push(w);prepare(w.token,w.entry);for(const page of w.required)prepare(w.token,page);prepare(w.token,s.memoir.index);
  for(const r of e.store.list('automatic-result',{parent:launch.task})){const result=call('tasks.inspectResult',()=>e.tasks.inspectResult(w.token,r.data.task));c.inspections.push({session:w.session,task:r.data.task,result});}
  c.completion='Considered the successful automatic task that needed no publication because ordinary work had already reduced its target. No new editorial change was commissioned.';c.finish=call('tasks.finish',()=>e.tasks.finish(w.token,'success',c.completion,key()));c.finalTask=structuredClone(e.store.get(launch.task));c.finalCycle=structuredClone(e.store.get('cycle:'+launch.task));
 }
 if(e.store.list('task').some(t=>t.state!=='finished'))throw Error('Unfinished task remains.');if(e.store.list('freeze',{state:'active'}).length)throw Error('Active protection remains.');
 const automaticResults=structuredClone(e.store.list('automatic-result')),messages=structuredClone(e.store.list('message'));
 const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
 for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,v instanceof Uint8Array?{$bytes:Buffer.from(v).toString('base64')}:v])));
 const payload={schema,tables};process.stdout.write(JSON.stringify({scenario:{...s,at:'2026-11-10T00:00:00.000Z',variant,baseVariant,baseDigest:base.digest,baseTrajectoryDigest:base.trajectory.digest,baseExecution:{composed:true,digest:createHash('sha256').update(executedBaseDriver).digest('hex')},commissions,managerCycles,automaticResults,messages},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:loadSystem().length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
