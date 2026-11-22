import test from 'node:test';
import assert from 'node:assert/strict';
import {workerTools} from '../src/runner.ts';
import {resolveHandle} from '../src/handles.ts';
import {citations} from '../src/pages.ts';
import {setup,worker,prepare,markdown,source as admit} from './helpers.ts';
const key=()=>crypto.randomUUID();
const opening='Venue planning depends on distinguishing instructions supplied by the venue from choices made by the people organizing a workshop. A delivery deadline limits one part of the plan; it does not by itself confirm a booking, describe access arrangements or establish when participants should arrive. This record keeps the supplied instruction with its source so a future reader can check the original wording before arranging a delivery. Further information can be added as it becomes available, with any conditions kept beside the claim they qualify rather than inferred from the deadline alone.';
async function invoke(tools:ReturnType<typeof workerTools>,name:string,args:any){
  // Pi prepares arguments before executing, resolving short handles.
  const tool=tools.find(t=>t.name===name)!,result=await tool.execute(key(),tool.prepareArguments!(args) as any);
  return JSON.parse((result.content[0] as any).text);
}
async function refusal(promise:Promise<unknown>,code:string){
  try{await promise;}catch(error:any){assert.equal(error.code,code,error.message);return JSON.parse(error.message);}
  assert.fail(`Expected ${code}`);
}
const index=(m:{index:string},w:{token:string},e:any)=>{prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);return e.read(w.token,m.index);};

test('a footnote cites a source by the handle a tool returned; the page stores its source ID (#807)',async()=>{
  const {e,m,s}=setup();try{
    const id=admit(e,s.token,'Venue instructions','The venue says deliveries must end by 17:00.');
    const w=worker(e,m.memoir),tools=workerTools(e,w.token);
    const read=await invoke(tools,'source_read',{source:id});
    assert.match(read.id,/^s-[a-z0-9]{6}$/);assert.equal(read.citableHere,true);
    assert.equal(read.content,'The venue says deliveries must end by 17:00.');assert.equal(resolveHandle(e.store,read.id),id);
    const page=index(m,w,e),body=`${opening}\n\nThe venue instructions say deliveries end by 17:00.[^venue]`;
    const saved=await invoke(tools,'draft_write',{page:'index',markdown:markdown('Index',`${body}\n\n[^venue]: ${read.id} Venue instructions.`)});
    assert.equal(saved.status,'draft');
    const draft=e.store.get(`${e.draftOwner(e.session(w.token))}:${m.index}`)!.data.body as string;
    assert.ok(draft.endsWith(`[^venue]: ${id} Venue instructions.`),draft);
    assert.doesNotMatch(draft,/\bs-[a-z0-9]{6}\b/);
    assert.deepEqual([...citations(draft)],[['venue',id]]);
    // The draft reads back with the handle (#867), and either form is accepted again.
    const preview=await invoke(tools,'draft_read',{page:'index'});
    assert.ok(preview.markdown.includes(`[^venue]: ${read.id} Venue instructions.`));
    const edited=await invoke(tools,'draft_edit',{page:'index',revision:saved.revision,edits:[{old:`[^venue]: ${read.id} Venue`,new:`[^venue]: ${read.id} The venue's`}]});
    assert.equal(e.store.get(`${e.draftOwner(e.session(w.token))}:${m.index}`)!.data.body.split('\n').at(-1),`[^venue]: ${id} The venue's instructions.`);
    const review=e.review(w.token,'Delivery rule','Record the venue delivery deadline.',[id],key());
    assert.equal(e.publish(w.token,review.token,key()).status,'published');
    const published=e.store.get(m.index)!.data;
    assert.equal(published.revision,resolveHandle(e.store,edited.revision));assert.ok(published.body.includes(`[^venue]: ${id} The venue's`));
    assert.equal(published.body,`${body}\n\n[^venue]: ${id} The venue's instructions.`);
    assert.notEqual(page.revision,published.revision);
  }finally{e.close();}
});

test('an unknown, foreign or listed source handle saves no draft (#807)',async()=>{
  const {e,m,s}=setup();try{
    const id=admit(e,s.token,'Venue instructions','The venue says deliveries must end by 17:00.');
    const other={memoir:m.editor},foreign=admit(e,s.token,'Elsewhere note','A fictional note held elsewhere.',other.memoir);
    const w=worker(e,m.memoir),tools=workerTools(e,w.token);index(m,w,e);
    const handle=(await invoke(tools,'source_read',{source:id})).id;
    const write=(definition:string)=>invoke(tools,'draft_write',{page:'index',markdown:markdown('Index',`${opening}\n\nThe venue instructions say deliveries end by 17:00.[^venue]\n\n[^venue]: ${definition}`)});
    const noDraft=()=>assert.equal(e.store.get(`${e.draftOwner(e.session(w.token))}:${m.index}`),undefined);
    let unknown='s-zzzzzz';while(e.store.get(unknown))unknown=`s-${crypto.randomUUID().replace(/[^a-z0-9]/g,'').slice(0,6)}`;
    const missing=await refusal(write(unknown),'missing_citation');
    assert.equal(missing.issue,'unknown_source');assert.equal(missing.source,unknown);assert.match(missing.message,new RegExp(`cites ${unknown}, which names no source.*Nothing was saved`));
    noDraft();
    const elsewhere=e.store.get(foreign)!;assert.equal(elsewhere.memoir,other.memoir);
    const {shortHandles}=await import('../src/handles.ts'),foreignHandle=shortHandles(e.store,foreign);
    assert.equal((await refusal(write(foreignHandle),'source_audience')).source,foreignHandle);
    noDraft();
    const listed=await refusal(write(`${handle} ${handle}`),'missing_citation');
    assert.equal(listed.issue,'definition_format');assert.match(listed.message,/more than one source ID.*as a tool returned it \(s-…\)/);
    noDraft();
  }finally{e.close();}
});
