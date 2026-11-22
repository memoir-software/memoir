import {setupUnit} from './native-helpers.ts';
import {join} from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,worker,prepare,workshopMarkdown,editor,attachFixtureResources} from './helpers.ts';
import {shortHandles} from '../src/handles.ts';
import type {Engine} from '../src/engine/core.ts';
import {workerTools} from '../src/runner.ts';
const key=()=>crypto.randomUUID();
function save(e:Engine,w:{token:string},summary:string){
  const r=e.review(w.token,summary,'Fictional test change.',[],key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved.',key());
}
/** Workshop, with a Bench care page and a binding `shared-methods` to a memoir with Tools. */
function fixture(){
  const f=setup(),{e,m}=f;
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const bench=e.draft(w.token,null,workshopMarkdown('Bench care','The bench is oiled weekly.'),key()).page;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,workshopMarkdown('Index','Workshop knowledge.\n\n[[bench-care]] covers the bench.'),key());for(const page of [m.index,bench])e.prepareEdit(w.token,page);save(e,w,'Add bench care');
  return {...f,bench};
}

test('writers name the pages they draft: published and newly drafted pages by name',()=>{
  const {e,m}=fixture();try{
    const w=worker(e,m.memoir);const index=e.read(w.token,'index');assert.equal(index.status,'delivered');
    e.prepareEdit(w.token,'index');const edited=e.draftEdit(w.token,'index',(index as any).revision,[{old:'Workshop knowledge.',new:'Workshop knowledge, kept current.'}],key());assert.equal(edited.page,m.index);
    assert.equal(e.draftRead(w.token,'[[index]]').status,'delivered');
    e.prepareEdit(w.token,e.store.unit.ordinary.root);const fresh=e.draft(w.token,null,workshopMarkdown('Glue','Fictional glue notes.'),key()).page;
    e.prepareEdit(w.token,'glue');assert.equal(e.draft(w.token,'glue',workshopMarkdown('Glue','Fictional glue notes, revised.'),key()).page,fresh);
    e.revertDraft(w.token,'glue',key());
  }finally{e.close();}
});

test('outside engine lookup uses the current name and still requires preparation',()=>{
  const {e,s}=fixture();try{
    assert.equal(e.read(s.token,'bench-care').status,'withheld');
  }finally{e.close();}
});

test('an unplaced page refusal names the memoir and its index',()=>{
  const {e,m}=fixture();try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    e.prepareEdit(w.token,e.store.unit.ordinary.root);e.draft(w.token,null,workshopMarkdown('Loose note','A fictional note without a parent.'),key());
    const refusal=(()=>{try{e.review(w.token,'Add note','Fictional.',[],key());}catch(error){return String((error as Error).message);}return '';})();
    assert.match(refusal,/unplaced_page/);assert.match(refusal,/"memoir":"workshop"/);assert.match(refusal,/"index":"index"/);
    assert.equal(refusal.includes(m.memoir),false);assert.equal(refusal.includes(m.index),false);
  }finally{e.close();}
});

test('the background editor names its memories as other readers do: no memoir or page IDs in its opening or status (#742)',async()=>{
  const f=setupUnit(),{e,m,s}=f;attachFixtureResources(e,join(f.root,'host.sqlite'));e.setResource('simulation',true);try{
    e.fund(m.memoir,100000,key());
    const mgr=editor(e,m.memoir,s.token),status=e.editor.status(mgr.token);
    const expected={editorMemory:{memoir:'workshop-editor-memory',index:'workshop-editor-memory:index'}};
    for(const opening of [mgr.editor!,status]){assert.deepEqual({editorMemory:opening.editorMemory},expected);assert.equal('guidance' in opening||'writing' in opening,false);}
    // Neither carries a long memoir or page ID anywhere, as the editor reads them.
    for(const shown of [mgr.editor,status].map(v=>JSON.stringify(shortHandles(e.store,v,'',true))))assert.doesNotMatch(shown,/\b[mp]_[0-9a-f]{32}\b/);
    // Its tools take those spellings: exploring each memory starts at that memory's index.
    const explore=workerTools(e,mgr.token,'editor').find(t=>t.name==='editor_explore')!;
    for(const [i,memory] of Object.values(expected).entries()){
      const explored=JSON.parse((await explore.execute(`c${i}`,{page:memory.index}) as any).content[0].text);
      assert.equal(explored.target.page,memory.index);assert.equal(explored.target.memoir,memory.memoir);
    }
  }finally{e.close();}
});
