import {mkdirSync,writeFileSync,copyFileSync,cpSync} from 'node:fs';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {type Role} from '../src/engine/core.ts';
import {readerNames} from '../src/presentation.ts';
import {workerTools} from '../src/runner.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {prepareUnitRestore,restoreUnit} from '../src/unit-restore.ts';
const markdown=(title:string,body:string)=>`---\n{}\n---\n# ${title}\n\n${body}`;
const out=resolve(process.argv[2]);mkdirSync(out,{mode:0o700});const path=join(out,'unit'),key=()=>crypto.randomUUID();
cpSync(new URL('../src/',import.meta.url),join(out,'source'),{recursive:true});
cpSync(new URL('../instructions/',import.meta.url),join(out,'system'),{recursive:true});
copyFileSync(new URL('../package-lock.json',import.meta.url),join(out,'package-lock.json'));copyFileSync(new URL(import.meta.url),join(out,'driver.ts'));
let clock='2026-10-06T12:00:00.000Z';
const {engine,unit}=createUnitEngine(path,'Fictional workshop',key(),{now:()=>clock});let e=engine,engineOpen=true;const calls:any[]=[];
const close=()=>{if(engineOpen){e.close();engineOpen=false;}};
async function call(token:string,role:Role,name:string,args:any={}){
  const names=readerNames(e,token);args={...args,...(args.page?{page:names.page(args.page)??args.page}:{}),...(args.pages?{pages:args.pages.map((p:string)=>names.page(p)??p)}:{})};
  const tool=workerTools(e,token,role).find(t=>t.name===name);assert.ok(tool,name);
  try{const result=await tool.execute(key(),args),text=result.content.find(c=>c.type==='text');assert.ok(text&&text.type==='text');
    const value=JSON.parse(text.text);calls.push({role,name,args,result:value});assert.ok(!value.error,JSON.stringify(value));return value;
  }catch(error){calls.push({role,name,args,error:String(error)});throw error;}
}
async function read(token:string,role:Role,page:string){
  const preparation=await call(token,role,'preparation',{page});
  for(const p of preparation)if(!p.delivered){const r=await call(token,role,'read',{page:p.page});assert.equal(r.status,'delivered');}
}
async function begin(task:string){const s=e.tasks.start(task,key(),key());await read(s.token,'report',s.entry);for(const p of s.required)await read(s.token,'report',p);return s;}
try{
  const m={memoir:unit.memoir,index:unit.ordinary.root};e.fund(m.memoir,100000,key());
  const author=e.createCredential(m.memoir,'Planner','owner'),s=e.contexts.open(author.token,key());await read(s.token,'external',s.entry);
  const testimony='The borrowed display stands are due back on 2026-10-06. No return receipt has been recorded.';
  e.unsent.source(s.token,m.memoir,{title:'Fictional planner note of 2026-10-06',content:testimony},key());e.unsent.add(s.token,m.memoir,{kind:'report',text:'Retain the last-known outstanding stand return with its evidence.'},key());
  const sent=e.store.get(e.unsent.send(s.token,m.memoir,key()).batches[0].batch)!,source=sent.data.sources[0];
  const t=e.tasks.launchBatch(sent.id,key()),w=e.tasks.start(t.task!,key(),key());await read(w.token,'report',w.entry);await read(w.token,'report',m.index);
  await call(w.token,'report','batch_read',{});await call(w.token,'report','source_read',{source});
  await call(w.token,'report','edit_prepare',{page:m.index});
  await call(w.token,'report','draft_write',{page:m.index,markdown:markdown('Index',`The workshop retains last-known outstanding preparations.\n\nThe planner's 2026-10-06 note says the borrowed stands are due back that day and no return receipt is recorded.[^note] Review their recorded status after the deadline. #remind/2026-10-07\n\n[^note]: ${source} Planner note.`)});
  const r=await call(w.token,'report','publication_review',{summary:'Save the stand-return preparation',explanation:'Retain the dated testimony and arrange later care of its current presentation.',sources:[source]});await call(w.token,'report','publication_commit',{token:r.token});
  await call(w.token,'report','item_confirm',{item:1,result:'saved',pages:[m.index]});await call(w.token,'report','task_finish',{outcome:'success',completion:'Saved the planner note with its source and scheduled its later review.'});
  assert.equal(e.tasks.launchDatedReview(m.memoir,key()).task,null);clock='2026-10-07T12:00:00.000Z';
  const dispatched=e.tasks.launchDatedReview(m.memoir,key()),task=dispatched.task!,first=await begin(task);const assigned=await call(first.token,'report','dated_review');
  await read(first.token,'report',assigned.current.page);await read(first.token,'report','sys_publish');
  await call(first.token,'report','session_handoff',{text:'The current stand-return passage was read. Inspect its retained planner note before deciding what the later date permits saying. No new outcome has been established.'});
  close();e=openUnitEngine(path,{now:()=>clock});engineOpen=true;const next=await begin(task);await call(next.token,'report','dated_review');await read(next.token,'report',m.index);await call(next.token,'report','source_read',{source});
  const old=e.store.get(m.index)!.data.body;const updated=old.replace("Review their recorded status after the deadline.","The due date has passed; the retained evidence does not establish whether the stands were returned.");
  await call(next.token,'report','edit_prepare',{page:m.index});
  await call(next.token,'report','draft_write',{page:m.index,markdown:markdown('Index',updated)});
  const repair=await call(next.token,'report','publication_review',{summary:'State the remaining uncertainty',explanation:'Preserve the original testimony and its citation. A passed deadline alone establishes no return outcome.',sources:[source]});await call(next.token,'report','publication_commit',{token:repair.token});
  await call(next.token,'report','task_finish',{outcome:'success',completion:'Reviewed current memory and the retained planner note. The date passed but return remains unconfirmed. Preserved the historical testimony and citation.'});
  assert.equal(e.tasks.launchDatedReview(m.memoir,key()).task,null);assert.equal(e.editor.eligibility(m.memoir).eligible,false);
  const records=e.store.list('dated-review'),tags=e.store.list('dated-tag'),final=e.store.get(m.index)!.data;
  assert.match(final.body,/does not establish whether/);assert.equal(records.length,1);assert.equal(records[0].state,'finished');
  close();const request={memoir:unit.memoir,generation:unit.generation,operation:'dated-review-exact-restore',processesStopped:true as const,destination:join(out,'held-snapshot')};
  const capture=prepareUnitRestore(path,request);assert.equal(capture.state,'held');assert.throws(()=>openUnitEngine(path),{code:'unit_fenced'});
  restoreUnit(path,{...request,commitment:capture.commitment});e=openUnitEngine(path,{now:()=>clock});engineOpen=true;
  assert.deepEqual(e.store.list('dated-review'),records);assert.deepEqual(e.store.list('dated-tag'),tags);assert.deepEqual(e.store.get(m.index)!.data,final);assert.equal(e.tasks.launchDatedReview(m.memoir,key()).task,null);
  writeFileSync(join(out,'result.json'),JSON.stringify({kind:'scripted_released_tool_review',providerInference:false,task,batch:sent.id,source,calls:calls.length,restoration:'exact same-placement post-hold snapshot restored; current host catalog preserved',outcome:'success'},null,2));
  writeFileSync(join(out,'final-page.md'),final.body);console.log(JSON.stringify({out,task,calls:calls.length}));
}finally{writeFileSync(join(out,'operations.json'),JSON.stringify(calls,null,2));close();}
