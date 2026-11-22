import {setupUnit as setup} from './native-helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {worker,prepare,workshopMarkdown} from './helpers.ts';
import {linkPassages,type Page} from '../src/pages.ts';
const key=()=>crypto.randomUUID();

test('a written link to a same-memoir page ID stores its readable name, and review shows how other pages introduce each changed page (#138)',()=>{
  const {e,m}=setup();
  try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);
    const child=e.draft(w.token,null,workshopMarkdown('Crate pickup','The fictional crates are collected at West Quay on November 12 at 09:30.'),key()).page;
    assert.match(child,/^p_/);
    e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,workshopMarkdown('Index','This fictional workshop keeps its plans here.\n\n- [['+child+']]'),key());
    const draftBody=e.draftRead(w.token,m.index) as any;
    assert.match(draftBody.markdown,/- \[\[crate-pickup\]\]/);assert.doesNotMatch(draftBody.markdown,/\[\[p_/);
    e.prepareEdit(w.token,child);
    const first=e.review(w.token,'Pickup','Records the pickup plan.',[],key()) as any;
    assert.deepEqual(first.incomingLinks,[{page:child,pageTitle:'Crate pickup',from:m.index,fromTitle:'Index',door:false,passage:'- [[crate-pickup]]'}]);
    e.publish(w.token,first.token,key());
    assert.match(e.store.get<Page>(m.index)!.data.body,/\[\[crate-pickup\]\]/);

    // A later writer describes the child on the index and adds a door from an
    // unrelated page; a third changes only the child.
    const d=worker(e,m.memoir);prepare(e,d.token,m.index);
    const notes=e.draft(d.token,null,workshopMarkdown('Workshop notes','The fictional workshop keeps general notes here.\n\nFor where crates leave, → [[crate-pickup]] has the plan.'),key()).page;
    e.prepareEdit(d.token,m.index);e.draft(d.token,m.index,workshopMarkdown('Index','This fictional workshop keeps its plans here.\n\n- [[crate-pickup]] gives the November 12 West Quay pickup time.\n- [['+notes+']] holds general notes.'),key());
    e.prepareEdit(d.token,notes);
    e.publish(d.token,e.review(d.token,'Notes','Adds notes and describes the pickup.',[],key()).token,key());

    const c=worker(e,m.memoir);prepare(e,c.token,m.index);prepare(e,c.token,child);
    e.prepareEdit(c.token,child);e.draft(c.token,child,workshopMarkdown('Crate pickup','The fictional crates are collected at East Yard on November 14 at 11:00.\n\nThe West Quay plan for November 12 was replaced after a closure.'),key());
    const review=e.review(c.token,'Move pickup','East Yard replaces West Quay.',[],key()) as any;
    // The parent is preparation; an unread door into the page is not shown.
    assert.deepEqual(review.incomingLinks,[
      {page:child,pageTitle:'Crate pickup',from:m.index,fromTitle:'Index',door:false,passage:'- [[crate-pickup]] gives the November 12 West Quay pickup time.'}]);
    // A referrer read in this context is shown in a fresh review.
    e.read(c.token,notes);
    const again=e.review(c.token,'Move pickup','East Yard replaces West Quay.',[],key()) as any;
    assert.equal(again.incomingLinks[1].passage,'For where crates leave, → [[crate-pickup]] has the plan.');
  }finally{e.close();}
});

test('a link passage is its list item or paragraph, centred on the link when long',()=>{
  const page=(body:string,targets:string[]):Page=>({id:'p_a',memoir:'m',title:'A',name:'a',body,parent:null,requires:[],links:targets.map(target=>({target,door:false})),revision:'',updated:''});
  assert.deepEqual(linkPassages(page('Opening.\n\n- [[one]] first\n  continued\n- [[two]] second\n\nAfter [[one]] again.',['p_1','p_2','p_1']),'p_1'),
    [{door:false,passage:'- [[one]] first\n  continued'},{door:false,passage:'After [[one]] again.'}]);
  const long=linkPassages(page('x'.repeat(2000)+' [[one]] '+'y'.repeat(2000),['p_1']),'p_1',100)[0]!.passage;
  assert.match(long,/^…x+ \[\[one\]\] y+…$/);assert.ok(long.length<=102);
});
