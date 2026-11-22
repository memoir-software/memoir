import {fixtureEditor} from '../tools/fixture-editor.ts';
import {readSequentially} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,worker,prepare,markdown,seedRequires} from './helpers.ts';
import {row,id} from '../src/store.ts';
import {deliverInstructions} from '../src/instruction-delivery.ts';
import type {Engine} from '../src/engine/core.ts';
const key=()=>crypto.randomUUID();
const toolsBody='The shared tools are sharpened weekly. This fictional workshop keeps a common set of hand tools so volunteers can work on the same equipment without each person buying a separate kit. The inventory explains which tools are shared and how the sharpening schedule fits their use. It does not certify the condition of any individual blade or replace the check made before a job. A volunteer who finds damage should set the affected tool aside and record what needs attention. Keeping identification and maintenance context together helps the next person choose the right tool without treating a remembered schedule as proof that the work was done.';
const careContext='This fictional workshop keeps blade care separate from its tool inventory so a change in maintenance instructions can be explained without changing which equipment is shared. Care notes describe what volunteers should do after a job and why those steps matter to the next person using the bench. They do not establish that a particular tool is safe or that someone has completed the recorded routine. Before using a blade, check its actual condition and retain any uncertainty about damage or missed maintenance. The inventory supplies equipment context; this page supplies the care instructions and their limitations.';
const careBody=(instruction:string)=>`${instruction} ${careContext}\n\nThe schedule is in → [[tools]].`;
const indexBody='This memoir preserves the fictional workshop knowledge that volunteers need when sharing tools and caring for the bench. It distinguishes the inventory, which identifies shared equipment and its planned sharpening, from the care instructions that explain what to do after use. Neither page is a current inspection record or permission to operate damaged equipment. Readers should keep the difference between a planned routine and a completed check clear when explaining these notes. Local reports can correct an instruction or add evidence of a missed task while preserving the reason for the earlier practice. The routes below help a new volunteer find the relevant account.';

function save(e:Engine,w:{token:string},summary:string){
  const r=e.review(w.token,summary,'Fictional test change.',[],key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved.',key());
}
/** A fictional memoir of `size` pages under its index, written directly. */
function archive(e:Engine,m:{memoir:string;index:string},size:number){
  const index=e.store.get(m.index)!.data,ids=Array.from({length:size},()=>id('p'));
  e.store.transaction(()=>{
    ids.forEach((page,n)=>{const p={...index,id:page,name:`archived-note-${n}`,title:`Archived note ${n}`,parent:m.index,requires:[],links:[],body:`Archived fictional note ${n} keeps an unrelated observation.`,revision:`fictional-${n}`};
      e.store.put(row('page',page,m.memoir,p));e.store.put(row('revision',id('rev'),m.memoir,{page:p,reason:'fictional'},'',page));});
    const p={...index,links:ids.map(target=>({target,door:false})),body:`${index.body}\n\n${ids.map(t=>`[[${t}]] keeps a note.`).join('\n')}`,revision:'fictional-index'};
    e.store.put(row('page',m.index,m.memoir,p));e.store.put(row('revision',id('rev'),m.memoir,{page:p,reason:'fictional'},'',m.index));
  });
  return m;
}
/** One native local branch; unrelated content lives in a separate unit. */
function fixture(unrelated:boolean){
  const f=setup(),{e,m}=f,shared=m;
  let sibling:ReturnType<typeof setup>|undefined;
  if(unrelated){sibling=setup();archive(sibling.e,sibling.m,300);}
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const tools=e.draft(w.token,null,markdown('Tools',toolsBody),key()).page;
  const care=e.draft(w.token,null,markdown('Tool care',careBody('Oil the blades after use.')),key()).page;
  e.draft(w.token,m.index,markdown('Index',indexBody+'\n\n[[tools]] lists the tools. [[tool-care]] explains tool care.'),key());
  for(const page of [m.index,tools,care])e.prepareEdit(w.token,page);save(e,w,'Add tools and care');seedRequires(e,care,[tools]);
  return {...f,shared,tools,care,sibling};
}
/** One operation's store reads, the records they returned, and its page
 * graph builds. */
function work<T>(e:Engine,fn:()=>T):{result:T;reads:number;rows:number;builds:number} {
  const reads=e.store.reads,rows=e.store.rowsRead,builds=e.graphBuilds,result=fn();
  return {result,reads:e.store.reads-reads,rows:e.store.rowsRead-rows,builds:e.graphBuilds-builds};
}
/** A writer's draft, review and commit, then a direct editor's startup
 * input and one read, each in one delivery transaction as the carriers run them. */
function operations(f:ReturnType<typeof fixture>){
  const {e,m,care}=f,deliver=<T>(fn:()=>T)=>work(e,()=>e.store.delivery(fn,()=>{}));
  const w=worker(e,m.memoir);prepare(e,w.token,care);prepare(e,w.token,f.shared.index);e.prepareEdit(w.token,care);
  const draft=deliver(()=>e.draft(w.token,care,markdown('Tool care',careBody('Oil the blades after each use.'),[f.tools]),key()));
  const review=deliver(()=>e.review(w.token,'Clarify tool care','Fictional clarification.',[],key()));
  const commit=deliver(()=>e.publish(w.token,review.result.token,key()));
  e.tasks.finish(w.token,'success','Saved.',key());
  const t=fixtureEditor(e,m.memoir,'Group the fictional workshop pages.');
  const r=e.tasks.start(t.task,key(),key());
  const startup=deliver(()=>deliverInstructions(e,r.token,[r.entry,...r.required]));
  const read=deliver(()=>readSequentially(e,r.token,care));
  return {draft,review,commit,startup,read};
}

test('native local links and recommendations resolve beside a separate large unit (#877)',()=>{
  const f=fixture(true),{e,shared,tools,care}=f;try{
    const p=e.store.get(care)!.data;
    assert.deepEqual(p.links,[{target:tools,door:true}]);assert.deepEqual(p.requires,[tools]);
    const {startup,read,commit}=operations(f);
    assert.equal(commit.result.status,'published');assert.deepEqual(e.store.get(care)!.data.requires,[tools]);
    assert.ok(startup.result.length>0);
    assert.equal(read.result.status,'delivered');
    if(read.result.status==='delivered'){assert.match(read.result.markdown,/→ \[\[tools\]\]/);assert.equal(read.result.markdown.includes(tools),false);}
  }finally{f.e.close();f.sibling?.e.close();}
});

test('a large unrelated memoir adds no store reads to a writer or an editor in another memoir (#877)',()=>{
  const small=fixture(false),large=fixture(true);try{
    const counts=(f:ReturnType<typeof fixture>)=>Object.fromEntries(Object.entries(operations(f)).map(([name,{reads,rows,builds}])=>[name,{reads,rows,builds}]));
    const without=counts(small),beside=counts(large);
    assert.deepEqual(beside,without);
  }finally{small.e.close();large.e.close();large.sibling?.e.close();}
});

test('each operation reads its page graph once per transaction until a page or draft is written (#877)',()=>{
  const f=fixture(false);try{
    const builds=Object.fromEntries(Object.entries(operations(f)).map(([name,{builds}])=>[name,builds]));
    assert.deepEqual(builds,{draft:1,review:1,commit:1,startup:1,read:1});
  }finally{f.e.close();f.sibling?.e.close();}
});

test('within one transaction a page graph follows each draft write and each rolled-back write (#877)',()=>{
  const f=fixture(false),{e,m,care}=f;try{
    const w=worker(e,m.memoir);prepare(e,w.token,care);prepare(e,w.token,f.shared.index);e.prepareEdit(w.token,care);
    const text=(words:string)=>markdown('Tool care',careBody(words),[f.tools]);
    const shown=()=>{const r=e.draftRead(w.token,care);return r.status==='delivered'?r.markdown:'';};
    const {builds}=work(e,()=>e.store.transaction(()=>{
      e.draft(w.token,care,text('Oil the blades daily.'),key());const daily=shown();assert.match(daily,/Oil the blades daily\./);assert.doesNotMatch(daily,/hourly/);
      const retained=e.store.get(`${w.session}:${care}`)!;assert.ok(retained);
      assert.throws(()=>e.store.transaction(()=>{e.draft(w.token,care,text('Oil the blades hourly.'),key());const hourly=shown();assert.match(hourly,/Oil the blades hourly\./);assert.doesNotMatch(hourly,/daily/);throw new Error('fictional rollback');}),/fictional rollback/);
      assert.equal(shown(),daily);assert.deepEqual(e.store.get(retained.id),retained);
    }));
    assert.ok(builds>=4,`${builds}`);
  }finally{e.close();}
});
