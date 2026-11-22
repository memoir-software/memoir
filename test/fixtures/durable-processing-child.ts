import {processingHostState} from './native-processing.ts';
// One processor process of the Pi Durable drills: ordinary LocalProcessing with
// the scripted provider. On request it hangs one
// scripted answer forever once a draft exists (a request still in flight at a deploy's graceful
// stop; the interval stands for its open socket, which ignores the abort) or kills itself with SIGKILL
// shortly after a tool starts. It ends as src/local-process.ts does.
import {LocalProcessing,stopLimits,type ExecuteWorker} from '../../src/local-processing.ts';
import {fixtureConfig,scriptedExecutor} from './local-processing-script.ts';
const {dir,mode,reviewed,hang,kill,chaos,interruptAfterMs}=JSON.parse(process.argv[2]!) as {dir:string;mode:'watch'|'drain';reviewed?:boolean;
  hang?:{role:string};interruptAfterMs?:number;kill?:{role:string;tool:string;delayMs:number};
  /** Kill at this scripted answer or tool start, counted across all tasks. */
  chaos?:{kind:'answer'|'tool';at:number;delayMs:number}};
const say=(value:unknown)=>process.stdout.write(JSON.stringify(value)+'\n');
let steps=0;
const step=(kind:'answer'|'tool')=>{if(chaos?.kind===kind&&++steps===chaos.at){say({chaos:steps,kind});if(!chaos.delayMs)process.kill(process.pid,'SIGKILL');setTimeout(()=>process.kill(process.pid,'SIGKILL'),chaos.delayMs);}};
// This cluster needs a current native publication dependency, not the retired
// editor-to-structural-scribe hierarchy. All actions still use sealed tools.
const scripted=scriptedExecutor({buildActions:(e,task)=>{
  const t=e.store.get(task)!;if(!reviewed||t.data.role!=='report'||!t.data.batch)return;
  const batch=e.store.get(t.data.batch)!;
  if(!batch.data.items.some((i:any)=>i.text==='Remember the fictional delivery deadline.'))return;
  const index=e.store.get(t.memoir)!.data.index,source=batch.data.sources[0];
  const pages:string[]=[],seen=new Set<string>();
  const visit=(id:string)=>{if(seen.has(id))return;seen.add(id);const p=e.store.get(id)!.data;
    if(p.parent)visit(p.parent);for(const r of p.memoir==='system'?p.requires??[]:[])visit(r);pages.push(id);};
  for(const page of ['sys_report',...t.data.required,index])visit(page);
  const call=(name:string,args:any)=>()=>({name,arguments:args});
  const result=(c:any,name:string)=>JSON.parse(c.messages.findLast((m:any)=>m.role==='toolResult'&&m.toolName===name).content[0].text);
  const body='The workshop record describes the arrangements people use when planning deliveries and other shared activities. It keeps each reported instruction with its source so staff can distinguish what was actually requested from assumptions made during a busy shift. Current guidance explains the relevant conditions before someone relies on a deadline, while earlier information remains available as history. This index introduces that practical purpose and provides a common starting point for later contributions. More detailed subjects can develop as the workshop supplies knowledge that future readers will need.';
  return [...pages.map(page=>call('read',{page})),call('batch_read',{}),call('source_read',{source}),call('edit_prepare',{page:index}),
    call('draft_write',{page:index,markdown:`---\nrequires: []\n---\n# Index\n\n${body}\n\nThe fictional workshop accepts deliveries until 17:00.[^deadline]\n\n[^deadline]: ${source}`}),
    call('publication_review',{summary:'Save delivery deadline',explanation:'Keep the source-backed deadline in the workshop orientation, following its local rule.',sources:[source]}),
    (c:any)=>({name:'task_wait',arguments:{task:result(c,'publication_review').reviewers[0]}}),
    (c:any)=>({name:'publication_commit',arguments:{token:result(c,'publication_review').token}}),
    call('item_confirm',{item:batch.data.items[0].item,result:'saved',pages:[index]}),
    call('task_finish',{outcome:'success',completion:'Saved the delivery deadline after independent rule review.'})];
},beforeAnswer:async(e,task)=>{
  step('answer');
  // Keep the actual reviewer pending throughout each requested kill interval.
  // This controls fixture timing only; it never invents a reviewer result.
  if(kill&&e.store.get(task)!.data.role==='reviewer')await new Promise(r=>setTimeout(r,300));
  if(hang&&e.store.get(task)!.data.role===hang.role&&e.store.list('draft',{state:'active'}).length){say({hanging:task});await new Promise(()=>setInterval(()=>{},1000));}
}});
let killing=false;
const execute:ExecuteWorker=(e,task,limits)=>scripted(e,task,{...limits,beforeOperation:(name:string,call:string)=>{
  step('tool');
  if(kill&&!killing&&e.store.get(task)!.data.role===kill.role&&name===kill.tool){killing=true;say({killing:task,call});setTimeout(()=>process.kill(process.pid,'SIGKILL'),kill.delayMs);}
}} as typeof limits);
if(interruptAfterMs!==undefined)stopLimits.interruptAfterMs=interruptAfterMs;
const p=new LocalProcessing(dir,fixtureConfig,execute,{unitHostState:processingHostState(dir)});
process.on('SIGTERM',()=>{say({stopping:true});p.stop('operator_stop');});
try{say({ready:true});say({result:mode==='watch'?await p.watch():await p.drain()});}
finally{await p.close();setTimeout(()=>process.exit(),1000).unref();}
