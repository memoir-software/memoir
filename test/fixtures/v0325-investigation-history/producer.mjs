/** Append or interleave fictional investigations using unchanged af668edc APIs.
 * Only the orchestration driver is composed. Released source is never edited;
 * SQL below only exports the final original database. */
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database,variant='external-source',baseDriver]=process.argv.slice(1);
const variants=['external-source','memory-parts','report-parts','report-partial','report-passages','manager-sources','manager-handoff','external-history','report-history','manager-history','history-ancestry','history-requires','structural-investigation','reviewer-investigation','shared-system-handles','external-revocation'];
if(!variants.includes(variant)||!baseDriver)throw Error('Unknown investigation variant or missing bound base driver.');
const navigation=['history-requires','structural-investigation','reviewer-investigation'].includes(variant),baseVariant=navigation?'requirement-chain':variant==='history-ancestry'?'outcome-matching':variant==='report-parts'?'handoff-draft':'unchanged-attention';
function investigate(e,call,token,source,pages,mode,tag){
 const context=e.session(token,false),out={tag,session:context.id,role:context.data.role,source,operations:[],histories:[]};
 function run(operation,input,action){const result=call(operation,action);out.operations.push({operation,input,result});return result;}
 if(source&&mode!=='history'){
  const locate=run('sourceLocate',{source},()=>e.sourceLocate(token,source));
  let first;if(mode!=='passages'){first=run('sourceReadPart',{source,offset:0,limit:17},()=>e.sourceReadPart(token,source,0,17));
  run('sourceReadPart',{source,offset:40,limit:31,version:first.version},()=>e.sourceReadPart(token,source,40,31,first.version));
  run('sourceReadPart',{source,offset:10,limit:40,version:first.version},()=>e.sourceReadPart(token,source,10,40,first.version));}
  const offsets=[[0,7],[14,9],[0,7],[0,Math.min(locate.totalCharacters,16000)]];
  // A UTF-16 boundary inside the emoji is intentionally delivered exactly.
  const content=e.store.get(source).data.content,emoji=content.indexOf('🍊');if(emoji>=0)offsets.splice(2,0,[emoji,1],[emoji+1,1]);
  for(const [offset,limit] of offsets)run('sourcePassage',{source,version:locate.version,offset,limit},()=>e.sourcePassage(token,source,locate.version,offset,limit));
  if(mode==='parts'){
   let part=first;while(!part.complete){const offset=part.firstUnreadOffset;part=run('sourceReadPart',{source,offset,limit:53,version:first.version},()=>e.sourceReadPart(token,source,offset,53,first.version));}
   run('sourcePassage',{source,version:locate.version,offset:0,limit:7},()=>e.sourcePassage(token,source,locate.version,0,7));
  }
  if(mode==='full')run('sourceRead',{source},()=>e.sourceRead(token,source));
 }
 for(const page of pages){
  const listing=run('pageHistory',{page},()=>e.pageHistory(token,page));
  const snapshots=[listing.revisions.at(-1).revision,listing.revisions[0].revision];
  for(const snapshot of [...new Set(snapshots)]){
   const seen=[];function read(target){let result=run('historyRead',{page:target,snapshot},()=>e.historyRead(token,target,snapshot));if(result.status==='withheld'){for(const p of result.missing)read(p.page);result=run('historyRead',{page:target,snapshot},()=>e.historyRead(token,target,snapshot));}if(result.status!=='delivered')throw Error('Expected historical delivery.');seen.push({page:target,result});return result;}
   read(page);read(page);out.histories.push({page,snapshot,seen});
  }
 }
 return out;
}
const originalBaseDriver=readFileSync(baseDriver,'utf8');let executedBaseDriver=originalBaseDriver;
function replaceOnce(before,after){if(executedBaseDriver.split(before).length!==2)throw Error('Original orchestration boundary changed: '+before);executedBaseDriver=executedBaseDriver.replace(before,after);}
replaceOnce('try{\n e.installSystem(teaching);',`const investigations=[];const investigate=${investigate.toString()};\ntry{\n e.installSystem(teaching);`);
replaceOnce('scenario:{at,variant,memoir,','scenario:{investigations,at,variant,memoir,');
if(!navigation)replaceOnce("'Orchard receives deliveries at the east gate. The gate opens at nine. Packing uses red crates.'","'Orchard receives deliveries at the east gate. The gate opens at nine. Packing uses red crates. The label is café 🍊; literal s-abcdef and quote \"yes\" remain evidence.'");
if(['memory-parts','report-parts'].includes(variant)){
 // Every whole source read is replaced by complete same-context JSON delivery.
 // No source credit is manufactured, including the continued report publisher.
 executedBaseDriver=executedBaseDriver.replaceAll('e.sourceRead(w.token,source)',`(investigations.push(investigate(e,call,w.token,source,[],'parts','complete-part-consultation')), {source,complete:true})`).replaceAll('e.sourceRead(w.token,seed.source)',`(investigations.push(investigate(e,call,w.token,seed.source,[],'parts','continued-source-consultation')), {source:seed.source,complete:true})`);
}
if(['report-partial','report-passages','report-history','history-ancestry'].includes(variant)){
 replaceOnce("let w=start(c);call('sourceRead',()=>e.sourceRead(w.token,seed.source));",`let w=start(c);investigations.push(investigate(e,call,w.token,seed.source,${variant==='report-history'?'[memoir.index]':variant==='history-ancestry'?'[secondPage]':'[]'},'${variant==='report-history'||variant==='history-ancestry'?'history':variant==='report-passages'?'passages':'partial'}','report-investigation'));${variant==='report-partial'||variant==='report-passages'?'':"call('sourceRead',()=>e.sourceRead(w.token,seed.source));"}`);
 // history-ancestry needs the child's current preparation for page-history listing.
 if(variant==='history-ancestry')executedBaseDriver=executedBaseDriver.replace('let w=start(c);investigations','let w=start(c);prepare(w.token,secondPage);investigations');
}
if(navigation){
 if(variant==='structural-investigation')replaceOnce("call('tasks.scratchpad',()=>e.tasks.scratchpad(structural.token,",`investigations.push(investigate(e,call,structural.token,assignmentSource,[],'partial','structural-investigation'));\n call('tasks.scratchpad',()=>e.tasks.scratchpad(structural.token,`);
 if(variant==='reviewer-investigation')replaceOnce("const verdict=call('reviewVerdict'",`investigations.push(investigate(e,call,reviewer.token,assignmentSource,[],'partial','reviewer-investigation'));\n const verdict=call('reviewVerdict'`);
 if(variant==='history-requires')replaceOnce("if(e.store.list('task').some(t=>t.state!=='finished'))",`investigations.push(investigate(e,call,reader.token,seed.source,[delivery,gate],'history','historical-required-ancestors'));\n if(e.store.list('task').some(t=>t.state!=='finished'))`);
}
writeFileSync(join(dirname(baseDriver),'executed-base-producer.mjs'),executedBaseDriver,{flag:'wx',mode:0o600});
const base=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',executedBaseDriver,root,database,baseVariant],{cwd:root,maxBuffer:128*1024*1024,timeout:120000,encoding:'utf8'}));
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const {presentResult,readerNames}=await import(pathToFileURL(join(root,'src/presentation.ts')));
let clock=Date.parse('2026-11-10T00:00:00.000Z'),sequence=0;
const e=new Engine(database,()=>new Date(clock++).toISOString()),calls=[...base.trajectory.calls],s=base.scenario,investigations=[...s.investigations],managerCycles=[],presentations=[];
const key=()=>`fictional-investigation-${++sequence}`;
function call(operation,action){try{const result=action();calls.push({operation,result});return result;}catch(error){calls.push({operation,error:{code:error.code,message:error.message}});throw error;}}
function prepare(token,page){for(const p of e.preparationStatus(token,page))if(!p.delivered){const r=call('read',()=>e.read(token,p.id));if(r.status!=='delivered')throw Error('Required reading withheld.');}}
try{
 if(['external-source','external-history','external-revocation'].includes(variant))investigations.push(investigate(e,call,s.reader.token,s.cycles[0].source,variant==='external-history'?[s.memoir.index]:[],variant==='external-history'?'history':'full','external-investigation'));
 if(variant==='shared-system-handles'){
  for(const reader of [s.reader,s.siblingContext]){
   const investigation=investigate(e,call,reader.token,undefined,['sys_meaning'],'history','shared-system-history');investigations.push(investigation);
   for(const op of investigation.operations.filter(op=>op.operation==='historyRead'&&op.result.status==='delivered')){
    const context=e.session(reader.token,false),shown=call('presentResult',()=>presentResult(e.store,op.result,readerNames(e,context,{system:'system',[context.memoir]:'local'}),false));presentations.push({session:context.id,memoir:context.memoir,raw:op.result,shown});
   }
  }
 }
 if(variant.startsWith('manager-')){
  const input={allowance:1000},launch=call('manager.launch',()=>e.manager.launch(s.memoir.memoir,input,key()));if(!launch.task)throw Error('Manager must be eligible.');
  const m={input,launch,initialTask:structuredClone(e.store.get(launch.task)),initialCycle:structuredClone(e.store.get('cycle:'+launch.task)),sessions:[],handoffs:[],reads:[],conclusions:[]};managerCycles.push(m);
  function start(){const w=call('tasks.start',()=>e.tasks.start(launch.task,'investigating-manager-'+m.sessions.length,key()));m.sessions.push(w);prepare(w.token,w.entry);for(const p of w.required)prepare(w.token,p);prepare(w.token,s.memoir.index);return w;}
  let w=start();
  const privateIndex=e.store.get(s.memoir.manager).data.index,guidance=e.store.get(s.memoir.guidance).data.index;prepare(w.token,privateIndex);prepare(w.token,guidance);
  investigations.push(investigate(e,call,w.token,s.cycles[0].source,variant==='manager-history'?[privateIndex,guidance,s.memoir.index,'sys_meaning']:[],variant==='manager-history'?'history':variant==='manager-sources'?'full':'partial','private-manager-investigation'));
  if(variant==='manager-handoff'){
   const text='Private investigative handoff: the successor needs its own exact-source passage and historical reading; earlier delivery is evidence only.';
   call('tasks.scratchpad',()=>e.tasks.scratchpad(w.token,text,key()));m.handoffs.push({session:w.session,text,result:call('tasks.handoff',()=>e.tasks.handoff(w.token,text,key()))});w=start();
   investigations.push(investigate(e,call,w.token,s.cycles[0].source,[s.memoir.index],'parts','successor-manager-investigation'));
  }
  call('manager.inbox',()=>e.manager.inbox(w.token));for(const id of m.initialCycle.data.incoming){const message=e.store.get(id);if(!message.data.replyRequired)continue;m.reads.push(call('manager.read',()=>e.manager.read(w.token,id)));const text='Private manager conclusion: exact retained evidence was investigated; this scripted result establishes no new editorial policy.';m.conclusions.push({message:id,text,result:call('manager.conclude',()=>e.manager.conclude(w.token,id,text,key()))});}
  m.completion='Private manager completion: retained the investigation and exact responsibility without claiming semantic quality.';m.finish=call('tasks.finish',()=>e.tasks.finish(w.token,'success',m.completion,key()));m.finalTask=structuredClone(e.store.get(launch.task));m.finalCycle=structuredClone(e.store.get('cycle:'+launch.task));
 }
 if(variant==='external-revocation')call('revokeCredential',()=>e.revokeCredential(s.member.account));
 if(e.store.list('task').some(t=>t.state!=='finished'))throw Error('Unfinished task remains.');
 const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),tables={};
 for(const table of schema.filter(r=>r.type==='table'))tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,v instanceof Uint8Array?{$bytes:Buffer.from(v).toString('base64')}:v])));
 const payload={schema,tables},digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
 process.stdout.write(JSON.stringify({scenario:{...s,variant,baseVariant,baseDigest:base.digest,baseTrajectoryDigest:base.trajectory.digest,baseExecution:{composed:executedBaseDriver!==originalBaseDriver,digest:createHash('sha256').update(executedBaseDriver).digest('hex')},investigations,managerCycles,presentations},teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:loadSystem().length},payload,digest:digest(payload),trajectory:{operations:calls.map(c=>c.operation),digest:digest(calls),calls}}));
}finally{e.close();}
