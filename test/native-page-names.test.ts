import test from 'node:test';
import assert from 'node:assert/strict';
import type {Page} from '../src/pages.ts';
import {setupUnit} from './native-helpers.ts';
import {worker,prepare,markdown} from './helpers.ts';
const key=()=>crypto.randomUUID();

const glazes='Glaze notes help a workshop keep practical observations separate from the labels used to find them. A title can include punctuation that makes its subject clearer to people, while a stable page name gives readers a simple spelling for navigation. These notes concern the fictional workshop’s cone-six material and the context needed to interpret it; they do not establish a firing schedule or a tested recipe. Later observations belong beside the methods and conditions that qualify them, with evidence for any specific claim. The page’s label supplies a route to that information, not a substitute for reading it.';
const index='Workshop memory gives volunteers a shared orientation before they open detailed subjects. It distinguishes the practical knowledge a subject contains from the short label used to find it, so a reader does not mistake a route description for complete instructions. The workshop’s notes may grow as more experience is reported, and their titles can carry punctuation useful to people. Navigation still needs one unambiguous name for each subject. This index explains the setting and introduces the subjects available here without supplying a recipe, a booking or a promise about the outcome of a particular workshop.';

test('names derived from new titles drop link syntax, and a title spelling is refused with the name',()=>{
  const f=setupUnit(),{e,m}=f;
  try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    const created=e.draft(w.token,null,markdown('Glazes: [cone 6] | notes',glazes),key());
    assert.equal(created.name,'glazes-cone-6-notes');
    assert.throws(()=>e.draft(w.token,null,markdown(':',glazes),key()),{code:'page_title'});
    for(const spelling of ['Glazes: [cone 6] | notes','glazes:-[cone-6]-|-notes'])
      assert.throws(()=>e.draft(w.token,m.index,markdown('Index',`${index}\n\n[[${spelling.replace(/[[\]]/g,'')}]] explains glazes.`),key()),
        (error:any)=>error.code==='link_target'&&error.message.includes('Link it as [[glazes-cone-6-notes]]'));
    e.draft(w.token,m.index,markdown('Index',index+'\n\n[[glazes-cone-6-notes]] explains glazes.'),key());
    e.prepareEdit(w.token,created.page);
    e.publish(w.token,e.review(w.token,'Seed','Fictional pages.',[],key()).token,key());
    assert.equal(e.store.get<Page>(m.index)!.data.body,index+'\n\n[[glazes-cone-6-notes]] explains glazes.');
  }finally{e.close();}
});
