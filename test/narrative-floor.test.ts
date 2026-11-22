import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parsePage,validateNarrative,contentRevision,type Page} from '../src/pages.ts';
import {setup,worker,prepare,markdown,commissioned} from './helpers.ts';

const key=()=>crypto.randomUUID();
const fixture=JSON.parse(readFileSync(new URL('../tools/fixtures/session-report-continuation-h1.json',import.meta.url),'utf8'));
const opening:string=fixture.seed.pages[0].body.split(/\n\s*\n/)[0];
const atLength=(n:number)=>opening.slice(0,n-1)+'.';
function short(action:()=>unknown,characters:number) {
  assert.throws(action,(error:any)=>{
    assert.equal(error.code,'narrative');
    const detail=JSON.parse(error.message);
    assert.equal(detail.issue,'opening_too_short');assert.equal(detail.characters,characters);assert.equal(detail.minimumCharacters,500);
    return true;
  });
}

test('narrative floor counts the first paragraph, excluding citations and review tags',()=>{
  short(()=>validateNarrative(atLength(499)),499);
  assert.doesNotThrow(()=>validateNarrative(atLength(500)));
  short(()=>validateNarrative(`${atLength(499)}[^a-very-long-citation-marker] #remind/2026-11-12<!-- memoir-review:dr_${'a'.repeat(32)} -->\n\n${opening}`),499);
  for(const link of ['[[equipment]]','[equipment](https://example.test)','[equipment][reference]','<https://example.test>'])
    assert.throws(()=>validateNarrative(`${opening} ${link}`),/link_in_opening_paragraph/);
  assert.doesNotThrow(()=>validateNarrative(`${opening}\n\n[[equipment]] explains maintenance.`));
  // Historical inspection is deliberately not a demand to rewrite old pages.
  assert.doesNotThrow(()=>parsePage(markdown('Legacy','A short earlier narrative.')));
});

test('the native continuation case rejects its observed 406-character rewritten opening',()=>{
  const observed="The circulation pump supplies the workshop's shared wash station. Volunteers must consider both equipment condition and measured flow when preparing washing tasks. A check records an observation at a particular time, rather than a promise that the same rate will persist after cleaning or a hose change. The workshop handbook supplies the flow interpretation; dated results remain available for comparison.";
  short(()=>validateNarrative(`${observed}[^seed]\n\n${fixture.continuation.paragraph}`),406);
  for(const p of fixture.seed.pages)assert.doesNotThrow(()=>validateNarrative(p.body));
});

test('a small parent-link repair must improve its narrative and preserves earlier drafts on refusal',()=>{
  const {e,m}=setup();try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    const child=e.draft(w.token,null,markdown('Equipment',opening),key()).page;
    const before=e.page(m.index),body=before.body;
    short(()=>e.draftEdit(w.token,m.index,before.revision,[{old:body,new:`${body}\n\n[[equipment]] explains equipment checks.`}],key()),body.split(/\n\s*\n/)[0].length);
    assert.equal(e.store.get(`${e.draftOwner(e.session(w.token))}:${child}`)?.state,'active');
    assert.equal(e.page(m.index).body,body);
    e.draft(w.token,m.index,markdown('Index',`${opening}\n\n[[equipment]] explains equipment checks.`),key());
    e.prepareEdit(w.token,child);
    e.publish(w.token,e.review(w.token,'Connect equipment','Give the parent useful context and a route to equipment.',[],key()).token,key());
    assert.match(e.page(m.index).body,/\[\[equipment\]\]/);
  }finally{e.close();}
});

test('publication rechecks old held drafts and reviews before committing',()=>{
  const {e,m}=setup();try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    e.draft(w.token,m.index,markdown('Index',opening),key());
    const held=e.store.get<Page>(`${e.draftOwner(e.session(w.token))}:${m.index}`)!;
    // A task can resume a draft made before this writing rule existed.
    held.data.body=atLength(499);held.data.revision=contentRevision(held.data);e.store.put(held);
    short(()=>e.review(w.token,'Earlier draft','Check a draft retained by an earlier build.',[],key()),499);
    assert.equal(e.store.list('publication',{parent:w.task}).length,0);
    assert.equal(e.page(m.index).body.length<500,true);
    e.draftRead(w.token,m.index);
    e.draft(w.token,m.index,markdown('Index',opening),key());
    const review=e.review(w.token,'Improved draft','Bring the edited page into the current writing rule.',[],key());
    // Simulate an older build's already-created review and matching held draft.
    const draft=e.store.get<Page>(`${e.draftOwner(e.session(w.token))}:${m.index}`)!;
    draft.data.body=atLength(499);draft.data.revision=contentRevision(draft.data);e.store.put(draft);
    const retained=e.store.get(review.token)!;retained.data.candidate=[draft.data];e.store.put(retained);
    short(()=>e.publish(w.token,review.token,key()),499);
    assert.equal(e.store.list('publication',{parent:w.task}).length,0);
  }finally{e.close();}
});

test('editing a child does not demand a rewrite of its untouched short parent',()=>{
  const {e,m}=setup();try{
    const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
    const child=e.draft(seed.token,null,markdown('Equipment',opening),key()).page;
    e.draft(seed.token,m.index,markdown('Index',`${opening}\n\n[[equipment]] explains equipment checks.`),key());e.prepareEdit(seed.token,child);
    e.publish(seed.token,e.review(seed.token,'Seed equipment','Create a small fictional tree.',[],key()).token,key());
    // Retain an old-format parent as input, without weakening current writes.
    const parent=e.store.get<Page>(m.index)!;
    parent.data.body='Workshop reference.\n\n[[equipment]] explains equipment checks.';
    parent.data.revision=contentRevision(parent.data);e.store.put(parent);
    const w=worker(e,m.memoir);prepare(e,w.token,child);e.prepareEdit(w.token,child);
    e.draft(w.token,child,markdown('Equipment',`${opening}\n\nChecks are recorded with their dates.`),key());
    e.publish(w.token,e.review(w.token,'Clarify equipment','Change the child only.',[],key()).token,key());
    assert.equal(e.page(m.index).body,parent.data.body);
    assert.match(e.page(child).body,/Checks are recorded/);
  }finally{e.close();}
});

test('renaming a short old page cannot bypass narrative validation',()=>{
  const {e,m,s}=setup();try{
    const w=commissioned(e,m.memoir,s.token,[m.index]);e.prepareEdit(w.token,m.index);
    short(()=>e.renamePage(w.token,m.index,'Workshop',key()),e.page(m.index).body.length);
    assert.equal(e.page(m.index).title,'Index');
    assert.equal(e.store.list('draft',{actor:e.draftOwner(e.session(w.token)),state:'active'}).length,0);
  }finally{e.close();}
});
