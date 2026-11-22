/** Recovery instructions must be callable through the worker's public tools,
 * including branch and snapshot names that differ from published names (#991). */
import test from 'node:test';
import assert from 'node:assert/strict';
import type {Engine,Role} from '../src/engine/core.ts';
import {workerTools} from '../src/runner.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {setup,worker,prepare,markdown,commissioned,extendPage} from './helpers.ts';

const key=()=>crypto.randomUUID();
const introductions={
 index:'The workshop brings volunteers together to maintain shared equipment and compare what they learn from using it. Its records distinguish an observation made during a particular check from permission to use equipment under other conditions. Readers begin with that distinction before following the routes to detailed records and individual checks. A later report can qualify an earlier observation without erasing the original account. The workshop keeps those relationships visible so a new volunteer can investigate the evidence, understand its limits and decide which retained account is relevant to the work at hand.',
 records:'Workshop records organize observations from equipment checks and explain how later accounts relate to earlier ones. Each record concerns a particular investigation rather than an unrestricted statement about every use of the equipment. A result can depend on the conditions of the check, and those qualifications belong with the observation when its presentation changes. Readers use this collection to locate the detailed checks, compare their stated conditions and follow the retained history when an apparent disagreement matters. Renaming the collection changes its route and label while preserving the identity and meaning of the checks below it.',
 checks:'Fictional workshop checks record what a volunteer observed under stated conditions and what remains untested. A completed check supplies evidence about that occasion; it does not by itself authorize a different use or establish the condition of another item. Readers compare the observation with its qualifications before relying on it, and retain the distinction between a planned check and a completed one. Later observations can add information without silently rewriting earlier testimony. This page keeps the detailed checks together beneath the collection that explains their purpose and relationship to the workshop records.'
};
function fixture(){
  const f=setup(),{e,m}=f,w=worker(e,m.memoir);prepare(e,w.token,m.index);
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const child=e.draft(w.token,null,markdown('Checks',introductions.checks),key()).page;
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const parent=e.draft(w.token,null,markdown('Records',introductions.records+'\n\n[[checks]] holds the checks.'),key()).page;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',introductions.index+'\n\n[[records]] holds the records.'),key());
  e.prepareEdit(w.token,parent);e.prepareEdit(w.token,child);
  e.publish(w.token,e.review(w.token,'Seed','Fictional preparation tree.',[],key()).token,key());
  e.tasks.finish(w.token,'success','Saved.',key());
  return {...f,parent,child};
}
function caller(e:Engine,token:string,role:Role='report'){
  const tools=workerTools(e,token,role);
  return async(name:string,args:any)=>{
    const tool=tools.find(t=>t.name===name);assert.ok(tool,`Available operation: ${name}`);
    const content=(await tool.execute(key(),tool.prepareArguments!(args) as any)).content[0];assert.equal(content.type,'text');
    return JSON.parse((content as {type:'text';text:string}).text);
  };
}
type Call=ReturnType<typeof caller>;
async function follow(call:Call,operation:string,args:any,pages:string[],assertUnread:()=>void=()=>{}){
  let result=await call(operation,args);
  for(const page of pages){
    assert.equal(result.status,'withheld');assert.equal(result.markdown,undefined);assertUnread();
    assert.equal(result.missing[0].page,page);
    assert.deepEqual(result.nextRead,{operation,arguments:{...(args.version?{version:args.version}:{}),page}});
    const recovered=await call(result.nextRead.operation,result.nextRead.arguments);
    assert.ok(['delivered','already_delivered'].includes(recovered.status));assertUnread();
    result=await call(operation,args);
  }
  assert.equal(result.status,'delivered');assert.equal(result.markdown,markdown('Checks',introductions.checks)+'\n');
}
function rename(f:ReturnType<typeof fixture>){
  const {e,m,s,parent,child}=f;prepare(e,s.token,m.index);
  const w=commissioned(e,m.memoir,s.token,[m.index,parent,child]);
  e.prepareEdit(w.token,m.index);e.prepareEdit(w.token,parent);e.renamePage(w.token,parent,'Archive',key());
  return w;
}

test('worker read gives executable first-missing recovery without reading the target',async()=>{
  const f=fixture(),{e,m,child}=f;try{
    const w=worker(e,m.memoir),call=caller(e,w.token);
    const first=await call('read',{page:'checks'});
    assert.equal(first.status,'withheld');assert.equal(e.preparationStatus(w.token,child).at(-1)!.delivered,false);
    await follow(call,'read',{page:'checks'},['index','records'],()=>assert.equal(e.preparationStatus(w.token,child).at(-1)!.delivered,false));
    // Changed preparation is recovered the same way, not mistaken for current credit.
    extendPage(e,m.memoir,f.parent,markdown('Records',introductions.records+' A later investigation must preserve the earlier qualifications.\n\n[[checks]] holds the checks.'));
    const changed=await call('read',{page:'checks'});
    assert.equal(changed.missing[0].changed,true);
    await follow(call,'read',{page:'checks'},['records']);
  }finally{e.close();}
});

test('a continued reorganization reads a renamed prerequisite by its branch name',async()=>{
  const f=fixture(),{e}=f;try{
    const w=rename(f);e.tasks.handoff(w.token,'Review and publish the retained rename.',key());
    const next=e.tasks.start(w.task,key(),key());prepare(e,next.token,next.entry);
    for(const page of next.required)prepare(e,next.token,page);
    // The editor's explicit task preparation legitimately supplies its index.
    // Its fresh context still lacks the renamed branch parent and target.
    assert.ok(next.required.includes(f.m.index));assert.equal(e.preparationStatus(next.token,f.m.index).at(-1)!.delivered,true);
    assert.throws(()=>e.read(w.token,'checks'),{code:'unavailable'});
    await follow(caller(e,next.token,'editor'),'read',{page:'checks'},['archive'],()=>assert.equal(e.preparationStatus(next.token,f.child).at(-1)!.delivered,false));
  }finally{e.close();}
});

for(const version of ['old','proposed'] as const)test(`review_page recovery keeps the ${version} snapshot and its prerequisite names`,async()=>{
  const f=fixture(),{e}=f;try{
    const w=rename(f),review=e.review(w.token,'Rename records','Keep the same pages and meaning.',[],key());
    const v=e.tasks.start(review.reviewers![0],key(),key());prepare(e,v.token,v.entry);
    for(const page of v.required)prepare(e,v.token,page);
    e.reviewStage(v.token);
    await follow(caller(e,v.token,'reviewer'),'review_page',{version,page:'checks'},['index',version==='old'?'records':'archive'],()=>assert.equal(e.store.db.prepare('SELECT revision FROM credits WHERE session=? AND page=?').get(`${v.session}:${review.token}:${version}`,f.child),undefined));
  }finally{e.close();}
});

test('outside withheld reads retain memoir-qualified executable recovery',()=>{
  const f=fixture(),{e,a}=f;try{
    const bridge=new MemoryBridge(e,a.token),context=key();
    const call=(name:string,args:any)=>bridge.call(name,args,context,key());
    assert.equal(call('startup',{}).isError,undefined);
    const result=JSON.parse(call('read',{memoir:'memoir',page:'checks'}).content[0].text);
    assert.equal(result.status,'withheld');assert.equal(result.markdown,undefined);assert.deepEqual(result.nextRead,{operation:'read',arguments:{memoir:'memoir',page:'records'}});
    assert.equal(call(result.nextRead.operation,result.nextRead.arguments).isError,undefined);
    const recovered=call('read',{memoir:'memoir',page:'checks'});assert.equal(recovered.isError,undefined);
    assert.equal(recovered.content[0].text,'# memoir / checks\n\n'+introductions.checks+'\n');
  }finally{e.close();}
});
