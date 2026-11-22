/** Fictional manager commissions through the unchanged released af668edc APIs.
 * The base and child histories share one original SQLite file. SQL only exports. */
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant='no-write',baseDriver]=process.argv.slice(1);
const variants=['no-write','published','child-handoff','manager-handoff','pending-at-handoff','published-handoff','two-children','explicit-target','required-read','inspection-repeat','inspection-full','fixed-clock','unread-result','unfinished-child','concurrent-children','child-during-parent-handoff','approved-review-handoff'];
if(!variants.includes(variant)||!baseDriver)throw Error('Unsupported manager-children variant or missing bound base driver.');
const baseVariant='post-completion-growth',executedBaseDriver=readFileSync(baseDriver,'utf8');
writeFileSync(join(dirname(baseDriver),'executed-base-producer.mjs'),executedBaseDriver,{flag:'wx',mode:0o600});
const base=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',executedBaseDriver,root,database,baseVariant],{cwd:root,maxBuffer:128*1024*1024,timeout:120000,encoding:'utf8'}));
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
let clock=Date.parse('2026-11-10T00:00:00.000Z'),sequence=0;
const e=new Engine(database,()=>new Date(variant==='fixed-clock'?clock:clock++).toISOString()),s=base.scenario,calls=[...base.trajectory.calls],commissions=[],managerCycles=[],refusals=[];
const key=()=>`fictional-manager-children-${++sequence}`;
function call(operation,action){try{const result=action();calls.push({operation,result});return result;}catch(error){calls.push({operation,error:{code:error.code,message:error.message}});throw error;}}
function refused(operation,code,action){try{action();throw Error('Expected '+code);}catch(error){if(error.code!==code)throw error;const r={operation,code,message:error.message};refusals.push(r);calls.push({operation,error:{code,message:error.message}});}}
function prepare(token,page){for(const p of e.preparationStatus(token,page))if(!p.delivered){const result=call('read',()=>e.read(token,p.id));if(result.status!=='delivered')throw Error('Required read withheld.');}}
const markdown=(title,body)=>`---\nrequires: []\n---\n# ${title}\n\n${body}\n`;
function readSnapshot(token,version,page){let r=call('reviewPage',()=>e.reviewPage(token,version,page));if(r.status==='withheld'){for(const p of r.missing)readSnapshot(token,version,p.id);r=call('reviewPage',()=>e.reviewPage(token,version,page));}if(!['delivered','already_delivered'].includes(r.status))throw Error('Snapshot delivery failed.');}
try{
 const managerInput={allowance:variant==='concurrent-children'?1500:6000,...(variant==='required-read'?{required:[s.memoir.index,e.store.get(s.memoir.manager).data.index,'sys_manager']}: {})};
 const launched=call('manager.launch',()=>e.manager.launch(s.memoir.memoir,managerInput,key()));if(!launched.task)throw Error('Expected activity-eligible manager.');
 const m={input:managerInput,launch:launched,initialTask:structuredClone(e.store.get(launched.task)),initialCycle:structuredClone(e.store.get('cycle:'+launched.task)),sessions:[],handoffs:[],inspections:[]};managerCycles.push(m);
 function startManager(){const w=call('tasks.start',()=>e.tasks.start(launched.task,`manager-parent-${m.sessions.length+1}`,key()));m.sessions.push(w);prepare(w.token,w.entry);for(const p of w.required)prepare(w.token,p);prepare(w.token,s.memoir.index);return w;}
 let manager=startManager();
 function handoffManager(restart=true){const text='Keep the exact commissioned child responsibilities. A successor must inspect their actual terminal results before completing this manager task.';call('tasks.scratchpad',()=>e.tasks.scratchpad(manager.token,text,key()));m.handoffs.push({session:manager.session,text,result:call('tasks.handoff',()=>e.tasks.handoff(manager.token,text,key()))});if(restart)manager=startManager();}
 function commission(publish=false){
  const input={role:'reorganization',assignment:publish?'Organize the supported packing practice in one linked details page. Preserve all source-supported meaning and qualifications; keep the original Packing page as a concise reader-facing route.':'Inspect whether the current source-supported receiving and packing organization needs change. Preserve useful organization unchanged if no justified structural improvement is needed, and return the actual result.',required:[s.memoir.index,s.packing],sources:[s.cycles[0].source],allowance:variant==='concurrent-children'?700:1000,...(variant==='explicit-target'?{memoir:s.memoir.memoir}: {})};
  const launch=call('manager.scribeLaunch',()=>e.manager.scribeLaunch(manager.token,input,key()));
  const c={input,launch,parentSession:manager.session,sessions:[],handoffs:[],stages:[],initialTask:structuredClone(e.store.get(launch.task))};commissions.push(c);return c;
 }
 function startChild(c){const w=call('tasks.start',()=>e.tasks.start(c.launch.task,`manager-child-${commissions.indexOf(c)+1}-${c.sessions.length+1}`,key()));c.sessions.push(w);prepare(w.token,w.entry);for(const p of w.required)prepare(w.token,p);for(const source of [...c.input.sources,c.launch.assignmentRecord])call('sourceRead',()=>e.sourceRead(w.token,source));return w;}
 function handoffChild(c,w){const text='Retain the same outward assignment, sources and current supported organization. Continue only after fresh required preparation.';call('tasks.scratchpad',()=>e.tasks.scratchpad(w.token,text,key()));c.handoffs.push({session:w.session,text,result:call('tasks.handoff',()=>e.tasks.handoff(w.token,text,key()))});return startChild(c);}
 function publication(c,w){
  const target=s.packing,original=structuredClone(e.store.get(target).data);
  const plan='Move the exact packing practice into one discoverable details page; preserve its original source qualification and leave an explicit route.',checks={original:'Read the original packing page and retained testimony.',preservation:'The details page preserves the exact old body and source reference.',connections:'The original canonical Packing page explains the new details route.'};
  call('tasks.scratchpad',()=>e.tasks.scratchpad(w.token,plan,key()));call('reorganizationCheck',()=>e.reorganizationCheck(w.token,checks,key()));
  const protection=call('reorganizationProtect',()=>e.reorganizationProtect(w.token,[target],false,key())),stage={plan,checks,protection,writerSession:w.session,drafts:[],reviewerSessions:[],packets:[]};c.stages.push(stage);
  const draft=(page,text)=>{const result=call('draft',()=>e.draft(w.token,page,text,key()));stage.drafts.push({page,text,result});return result;};
  const detail=draft(null,markdown('Packing practice',original.body));c.newPage=detail.page;
  draft(target,markdown(original.title,`The Orchard uses red crates for packing.[^seed]\n\n[[${detail.page}]] retains the supported packing practice and its source qualification.\n\n[^seed]: ${s.cycles[0].source}`));
  const sources=[...c.input.sources,c.launch.assignmentRecord];stage.review=call('review',()=>e.review(w.token,'Organize the packing practice','Preserve the source-supported packing knowledge and make its detail discoverable.',sources,key()));
  const rw=call('tasks.start',()=>e.tasks.start(stage.review.reviewers[0],`manager-child-review-${commissions.indexOf(c)+1}`,key()));stage.reviewerSessions.push(rw);prepare(rw.token,rw.entry);for(const p of rw.required)prepare(rw.token,p);for(const source of sources)call('sourceRead',()=>e.sourceRead(rw.token,source));
  const packet=call('reviewStage',()=>e.reviewStage(rw.token));stage.packets.push(packet);for(const version of ['old','proposed'])for(const p of packet.readingRequired[version])readSnapshot(rw.token,version,p);
  stage.verdict=call('reviewVerdict',()=>e.reviewVerdict(rw.token,stage.review.token,true,checks,key()));call('tasks.finish',()=>e.tasks.finish(rw.token,'success','Checked the exact preserved packing practice and source qualification, with the new ordinary route.',key()));
  if(variant==='approved-review-handoff'){w=handoffChild(c,w);stage.publisherSession=w.session;}
  stage.publication=call('publish',()=>e.publish(w.token,stage.review.token,key(),stage.review.warnings?.map(v=>v.id)??[]));
 }
 const first=commission(['published','published-handoff','approved-review-handoff'].includes(variant));
 let concurrent;
 if(variant==='concurrent-children'){concurrent=commission(false);handoffManager();if(!manager.lastSession)throw Error('Expected final parent session while both allocations remain outstanding.');}
 if(variant==='pending-at-handoff')handoffManager();
 if(variant==='child-during-parent-handoff')handoffManager(false);
 let child=startChild(first);
 if(variant==='child-handoff')child=handoffChild(first,child);
 if(['published','published-handoff','approved-review-handoff'].includes(variant)){publication(first,child);child=first.sessions.at(-1);}
 if(variant==='published-handoff')child=handoffChild(first,child);
 if(variant==='unfinished-child'){
  refused('tasks.finish.parent-unfinished','children_unfinished',()=>e.tasks.finish(manager.token,'success','Cannot complete while a commissioned child is unfinished.',key()));
 }else{
  function finishChild(c,w){c.completion=c.stages.length?'Preserved the exact packing practice in a discoverable details page with independent source review.':'Inspected the source-supported organization and found no justified structural change necessary. The existing routes remain useful.';c.finish=call('tasks.finish',()=>e.tasks.finish(w.token,'success',c.completion,key()));c.finalTask=structuredClone(e.store.get(c.launch.task));c.pendingResult=structuredClone(e.store.get('result:'+c.launch.task));}
  finishChild(first,child);
  if(concurrent){const next=startChild(concurrent);finishChild(concurrent,next);}
  if(variant==='child-during-parent-handoff')manager=startManager();
  if(variant==='two-children'){const second=commission(true),next=startChild(second);publication(second,next);finishChild(second,next);}
  if(variant==='manager-handoff')handoffManager();
  refused('tasks.finish.parent-unread','child_results_unread',()=>e.tasks.finish(manager.token,'success','Cannot complete before actual child result delivery.',key()));
  if(variant!=='unread-result'){
   for(const c of [...commissions].reverse()){const result=call('tasks.inspectResult',()=>e.tasks.inspectResult(manager.token,c.launch.task,variant==='inspection-full'));m.inspections.push({session:manager.session,task:c.launch.task,result});if(variant==='inspection-repeat'){const again=call('tasks.inspectResult',()=>e.tasks.inspectResult(manager.token,c.launch.task));m.inspections.push({session:manager.session,task:c.launch.task,result:again});}}
   m.completion='Considered the actual child results and the original automatic maintenance responsibility. No pending child result or unfinished work remains.';m.finish=call('tasks.finish',()=>e.tasks.finish(manager.token,'success',m.completion,key()));
  }
 }
 m.finalTask=structuredClone(e.store.get(m.launch.task));m.finalCycle=structuredClone(e.store.get('cycle:'+m.launch.task));
 const diagnostic=['unread-result','unfinished-child'].includes(variant);
 if(!diagnostic&&e.store.list('task').some(t=>t.state!=='finished'))throw Error('Unfinished task remains.');if(e.store.list('freeze',{state:'active'}).length)throw Error('Active protection remains.');
 const childResults=structuredClone(e.store.list('child-result')),automaticResults=structuredClone(e.store.list('automatic-result')),messages=structuredClone(e.store.list('message'));
 const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
 for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,v instanceof Uint8Array?{$bytes:Buffer.from(v).toString('base64')}:v])));
 const payload={schema,tables};process.stdout.write(JSON.stringify({scenario:{...s,at:'2026-11-10T00:00:00.000Z',variant,baseVariant,baseDigest:base.digest,baseTrajectoryDigest:base.trajectory.digest,baseExecution:{composed:false,digest:createHash('sha256').update(executedBaseDriver).digest('hex')},commissions,managerCycles,childResults,automaticResults,messages,diagnostic,refusals},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:loadSystem().length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
