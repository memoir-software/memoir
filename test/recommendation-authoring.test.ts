import test from 'node:test';
import assert from 'node:assert/strict';
import {worker,markdown} from './helpers.ts';
import {setupUnit,prepare} from './native-helpers.ts';
const lead='The workshop preserves practical observations so volunteers can prepare a shared session from a common understanding. This record separates the purpose of the guidance from the specific details supplied below, allowing later readers to distinguish established instructions from a fictional example. Each contribution should keep its source and uncertainty intact while improving how the subject is explained. Related pages provide more detail when it helps a particular task; following those routes remains a choice, and the present page supplies the context needed to decide which detail is useful.';
const key=()=>crypto.randomUUID();

/** Ordinary page recommendations are authored navigation, not structural policy. */
function fixture(){
 const f=setupUnit(),{e,m}=f,w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
 const email=e.draft(w.token,null,markdown('Email',lead+'\n\nEmail drafts stay unsent until checked.'),key()).page;
 const style=e.draft(w.token,null,markdown('Style',lead+'\n\nA brief opening names the request.'),key()).page;
 const research=e.draft(w.token,null,markdown('Research',lead+'\n\nResearch email states what was tried.'),key()).page;
 e.draft(w.token,m.index,markdown('Index',`${lead}\n\nWorkshop correspondence.\n\n[[email]] explains email.\n\n[[style]] explains style.\n\n[[research]] explains research.`),key());
 for(const target of [m.index,email,style,research])e.prepareEdit(w.token,target);
 e.publish(w.token,e.review(w.token,'Fixture','Fictional pages.',[],key()).token,key());e.tasks.finish(w.token,'success','Saved.',key());
 return {...f,email,style,research};
}

test('native report scribes add, reorder and remove recommendations without structural-policy authority',()=>{
 const f=fixture(),{e,m,email,style,research}=f;try{
  for(const role of ['report'] as const){
   for(const requires of [[email],[email,style],[style,email],[]]){
    const w=worker(e,m.memoir,undefined,role);prepare(e,w.token,research);for(const page of requires)prepare(e,w.token,page);e.prepareEdit(w.token,research);
    e.draft(w.token,research,markdown('Research',lead+'\n\nResearch email states what was tried and what remains.',requires),key());
    const review=e.review(w.token,'Update research recommendations','Keep the useful recommended context.',[],key());
    assert.equal(e.publish(w.token,review.token,key()).status,'published');e.tasks.finish(w.token,'success','Saved recommendations.',key());
    assert.deepEqual(e.page(research).requires,requires);
   }
   const w=worker(e,m.memoir,undefined,role);prepare(e,w.token,style);
   assert.equal(e.draft(w.token,null,markdown('Openings',lead+'\n\nOpenings follow the recommended style.',[style]),key()).status,'draft');
  }
 }finally{e.close();}
});

test('recommendation cycles publish and stay optional for a fresh reader',()=>{
 const f=fixture(),{e,m,a,email,style,research}=f;try{
  const w=worker(e,m.memoir);for(const page of [email,style,research]){prepare(e,w.token,page);e.prepareEdit(w.token,page);}
  e.draft(w.token,email,markdown('Email',lead+'\n\nEmail drafts stay unsent until checked.',[research]),key());
  e.draft(w.token,research,markdown('Research',lead+'\n\nResearch email states what was tried.',[email]),key());
  e.draft(w.token,style,markdown('Style',lead+'\n\nA brief opening names the request.',[style]),key());
  e.publish(w.token,e.review(w.token,'Recommend connected context','Recommendations can be cyclic without becoming preparation.',[],key()).token,key());e.tasks.finish(w.token,'success','Saved.',key());
  const fresh=e.contexts.open(a.token,key());prepare(e,fresh.token,fresh.entry);prepare(e,fresh.token,m.index);
  assert.equal(e.read(fresh.token,research).status,'delivered');
  assert.equal(e.preparationStatus(fresh.token,email).at(-1)!.delivered,false,'reading a recommendation never preloads its target');
  assert.equal(e.read(fresh.token,style).status,'delivered');
  assert.match(e.read(fresh.token,research).markdown!,/Recommended context \(optional\)/);
 }finally{e.close();}
});
