import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {contentRevision,renderPage} from '../src/pages.ts';
import {datedTags,stripReviewMarkers} from '../src/dated-reviews.ts';
import {row,MemoirError} from '../src/store.ts';
import {setup,prepare,worker,markdown,dispatcher,attachFixtureResources} from './helpers.ts';
const key=()=>crypto.randomUUID();
// Host observation of fresh fictional state, not an ordinary account inspection.
const retainedNotices=(e:Engine,owner:string)=>{const notices=e.store.list('message').filter(r=>r.data.kind==='execution-failure');for(const notice of notices)assert.equal(notice.data.recipient,owner);return notices;};
function fixture(at='2026-10-07T12:00:00.000Z'){
  let now=at;const f=setup(()=>now);
  return {...f,setTime:(date:string)=>{now=date;}};
}
function save(e:Engine,memoir:string,page:string,body:string,sources:string[]=[]){
  const w=worker(e,memoir);prepare(e,w.token,page);const old=e.store.get(page)!.data;
  e.prepareEdit(w.token,page);e.draft(w.token,page,markdown(old.title,body,old.requires),key());
  for(const source of sources)e.sourceRead(w.token,source);
  const review=e.review(w.token,'Fictional page care','Preserve the given fictional test statements.',sources,key());e.publish(w.token,review.token,key());e.tasks.finish(w.token,'success','Saved the fixture.',key());return review;
}
function begin(e:Engine,task:string){const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);return s;}
function finish(e:Engine,task:string,outcome:'success'|'unable'='success'){
  const w=begin(e,task);const info=e.tasks.datedReviewRead(w.token);if(info.current.present)prepare(e,w.token,info.current.page);
  e.tasks.finish(w.token,outcome,'Considered the retained assignment; no new outcome is recorded.',key());return w;
}
const overview='The workshop records preparation for its fictional exhibition, keeping practical arrangements distinct from evidence about what volunteers have actually completed. Its record introduces outstanding work and preserves earlier plans so that a later reader can understand what was expected without mistaking a deadline for an observed outcome. When details move to another page, the index supplies a route rather than another copy of the account. Later updates can explain completed or obsolete matters while leaving their earlier context discoverable. These pages support memory care; they do not send reminders or authorize an assistant to perform outside work.';
const body='The workshop retains its last-known outstanding preparations. Review their recorded status after the due date. A recorded deadline describes what was planned, not proof that an activity was completed or missed. Volunteers may later supply a more recent account, but in its absence the memory should keep the outcome explicitly uncertain. The scheduled review is a chance to inspect current knowledge and retained evidence, preserve useful history, and decide whether the old presentation still helps readers. Each passage keeps its own review identity so that moving or rewording it does not silently create another task or discard care already performed.\n\n- Return the stands by 2026-10-06. #remind/2026-10-07';

test('due sourced memory is qualified without inventing an outcome and stays quiet after fresh use',()=>{
  const {e,m,a,setTime}=fixture('2026-10-06T23:59:59.999Z');try{
    const original='The fictional exhibition coordinator asked for the stands to be returned by 2026-10-06. No return confirmation was supplied.';
    const source=e.admitSource(m.memoir,a.account,'Fictional preparation note',original);
    save(e,m.memoir,m.index,body.replace('Return the stands by 2026-10-06.','The coordinator asked for the stands back by 2026-10-06; completion is unconfirmed.[^note]')+'\n\n[^note]: '+source,[source]);
    const seed=e.page(m.index).body,tag=e.store.list('dated-tag')[0],assigned=e.store.get(tag.data.current)!;
    assert.equal(e.tasks.launchDatedReview(m.memoir,key()).task,null);
    setTime('2026-10-07T00:00:00.000Z');const due=e.tasks.launchDatedReview(m.memoir,key());assert.ok(due.task);
    const w=begin(e,due.task!),credits=e.store.db.prepare('SELECT * FROM credits').all(),inspection=e.tasks.datedReviewRead(w.token);
    assert.deepEqual(e.store.db.prepare('SELECT * FROM credits').all(),credits);
    assert.equal(inspection.readingCredit,false);assert.equal(inspection.assigned.snapshot,assigned.data.snapshot);
    prepare(e,w.token,m.index);assert.equal(e.sourceRead(w.token,source).content,original);e.prepareEdit(w.token,m.index);
    const revised=seed.replace('The coordinator asked for the stands back by 2026-10-06; completion is unconfirmed.',
      'The coordinator’s recorded return date, 2026-10-06, has passed. The retained note contains no return confirmation, so completion remains unconfirmed.');
    e.draft(w.token,m.index,markdown('Index',revised),key());
    const review=e.review(w.token,'Qualify the last-known preparation','The deadline passed; the source supplies no completion outcome.',[source],key());
    const publication=e.publish(w.token,review.token,key()).publication;
    e.tasks.finish(w.token,'success','Qualified the passed date while retaining the original uncertainty and source.',key());
    assert.equal(e.page(m.index).body,revised);assert.equal(e.store.get(tag.id)!.data.current,assigned.id);
    const ended=e.store.get(assigned.id)!;assert.equal(ended.state,'finished');assert.equal(ended.data.task,due.task);assert.equal(ended.data.outcome,'success');
    assert.equal(e.store.list('publication',{parent:due.task!}).length,1);
    assert.deepEqual(e.store.get(publication)!.data.sources,[source]);
    const reader=e.contexts.open(a.token,key());prepare(e,reader.token,reader.entry);
    const current=e.read(reader.token,m.index);assert.equal(current.status,'delivered');if(current.status!=='delivered')throw Error('Current qualification withheld');
    assert.equal(current.markdown,renderPage({...e.page(m.index),body:revised},true));
    assert.equal(e.sourceRead(reader.token,source).content,original);
    const earlier=e.historyRead(reader.token,m.index,assigned.data.snapshot);assert.equal(earlier.status,'delivered');
    if(earlier.status!=='delivered')throw Error('Original preparation withheld');
    assert.equal(earlier.markdown,renderPage({...e.page(m.index),body:seed},true));
    setTime('2026-11-07T00:00:00.000Z');const writes=e.store.writes,tasks=e.store.list('task'),publications=e.store.list('publication');
    assert.equal(e.tasks.datedReviewStatus(m.memoir).review,null);assert.equal(e.tasks.launchDatedReview(m.memoir,key()).task,null);
    assert.equal(e.store.writes,writes);assert.deepEqual(e.store.list('task'),tasks);assert.deepEqual(e.store.list('publication'),publications);
  }finally{e.close();}
});

test('tags validate calendar dates, preserve identities and ignore literal Markdown examples',()=>{
  const first=datedTags(body,true);assert.equal(first.tags.length,1);assert.equal(first.tags[0].date,'2026-10-07');assert.deepEqual(datedTags(first.body,true),first);
  assert.equal(stripReviewMarkers(first.body),body);
  const examples='`#remind/2026-99-99`\n\n```markdown\n#remind/2026-10-07\n```\n\n> #remind/2026-10-07\n\n    #remind/2026-10-07\n\n[^a]: #remind/2026-10-07';
  assert.equal(datedTags(examples,true).tags.length,0);
  for(const date of ['2026-02-29','2026-13-01','2026-00-01','0000-01-01','2026-10-077','2026-1-07'])assert.throws(()=>datedTags(`#remind/${date}`,true),/calendar date/);
  assert.equal(datedTags('#remind/2028-02-29.',true).tags[0].date,'2028-02-29');
  assert.equal(datedTags('- Exhibition preparations:\n    - Return the stands. #remind/2026-10-07',true).tags.length,1);
  assert.equal(datedTags('- Exhibition preparations:\n    Continue this review #remind/2026-10-07',true).tags.length,1);
  for(const example of ['<!-- example only: #remind/2026-10-07 -->','<!-- unfinished\n#remind/2026-10-07','- Example:\n\n      #remind/2026-10-07','``wrapped\n#remind/2026-10-07``'])assert.equal(datedTags(example,true).tags.length,0,example);

});

test('only committed tags schedule work; exact UTC deadline, atomic funds and receipt replay',()=>{
  const {e,m,setTime}=fixture('2026-10-06T23:59:59.999Z');try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body),key());assert.equal(e.tasks.datedReviewStatus(m.memoir).review,null);
    const r=e.review(w.token,'Add review','Fictional care.',[],key());assert.match(r.candidate[0].markdown!,/memoir-review:dr_/);e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved.',key());
    const writes=e.store.writes;assert.equal(e.tasks.launchDatedReview(m.memoir,key()).task,null);assert.equal(e.store.writes,writes);
    setTime('2026-10-07T00:00:00.000Z');const tasks=e.store.list('task').length;
    e.funding.recordUsage(w.task,'fictional-publication-call',e.funding.budgetAvailable(m.memoir).balance);
    const blockedKey=key();assert.equal(e.funding.budgetAvailable(m.memoir).balance,0);
    assert.throws(()=>e.tasks.launchDatedReview(m.memoir,blockedKey),{code:'resource_pause'});assert.equal(e.store.receipt('dated-dispatcher',blockedKey),undefined);
    assert.equal(e.funding.budgetAvailable(m.memoir).balance,0);assert.equal(e.store.list('task').length,tasks);assert.equal(e.store.list('dated-review')[0].state,'pending');
    e.fund(m.memoir,10000,key());
    const k=key(),t=e.tasks.launchDatedReview(m.memoir,k);assert.ok(t.task);
    // The assignment names the page; dated_review returns its location.
    const assignment=e.store.get(t.task!)!.data.assignment;assert.match(assignment,/on the page "[^"]+"\./);assert.doesNotMatch(assignment,/\b(p|dated)_[0-9a-f]{32}\b|revision/);assert.deepEqual(e.tasks.launchDatedReview(m.memoir,k),t);
    assert.throws(()=>e.tasks.launchDatedReview('m_'+'0'.repeat(32),k),{code:'operation_key_reused'});assert.equal(e.tasks.launchDatedReview(m.memoir,key()).task,null);
    const task=e.store.get(t.task!)!;assert.equal(task.data.role,'report');assert.equal(task.memoir,m.memoir);assert.equal(task.parent,'');assert.equal(task.data.batch,undefined);assert.equal('delegation' in task.data,false);
    assert.equal(e.editor.eligibility(m.memoir).eligible,false);
  }finally{e.close();}
});

test('same-date passages have independent identities; unchanged/reflowed rewrites retain completed review',()=>{
  const {e,m}=fixture();try{
    save(e,m.memoir,m.index,body+'\n\n- Check label wording. #remind/2026-10-07');const tags=e.store.list('dated-tag');assert.equal(tags.length,2);
    const t=e.tasks.launchDatedReview(m.memoir,key());finish(e,t.task!);
    const text=e.store.get(m.index)!.data.body.replace('Return the stands','Return\nthe stands');save(e,m.memoir,m.index,text);
    assert.equal(e.store.list('dated-review').length,2);assert.equal(e.store.get(e.store.get(t.task!)!.data.datedReview)!.state,'finished');
    const second=e.tasks.launchDatedReview(m.memoir,key());finish(e,second.task!);assert.equal(e.tasks.launchDatedReview(m.memoir,key()).task,null);
  }finally{e.close();}
});

test('ordinary cross-page movement retains tag and pending generation through a combined publication',()=>{
  const {e,m}=fixture();try{
    save(e,m.memoir,m.index,body);const tag=e.store.list('dated-tag')[0],generation=tag.data.current;
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);
    e.prepareEdit(w.token,e.store.unit.ordinary.root);const child=e.draft(w.token,null,markdown('Preparations',e.store.get(m.index)!.data.body),key()).page;
    e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',overview+'\n\n[[preparations]] holds outstanding preparations.'),key());
    e.prepareEdit(w.token,child);const r=e.review(w.token,'Move preparations','Keep the review with its passage.',[],key());assert.deepEqual(r.datedReviewWarnings,[]);e.publish(w.token,r.token,key());
    assert.equal(e.store.get(tag.id)!.parent,child);assert.equal(e.store.get(tag.id)!.data.current,generation);assert.equal(e.store.get(generation)!.data.page,child);
    const dispatched=e.tasks.launchDatedReview(m.memoir,key());const begun=begin(e,dispatched.task!);assert.equal(e.tasks.datedReviewRead(begun.token).assigned.page,child);
  }finally{e.close();}
});

test('duplicate markers refuse and removed identity is explicitly warned before withdrawal',()=>{
  const {e,m}=fixture();try{
    save(e,m.memoir,m.index,body);const original=e.store.get(m.index)!.data.body,tag=e.store.list('dated-tag')[0];
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);
    e.prepareEdit(w.token,m.index);assert.throws(()=>e.draft(w.token,m.index,markdown('Index',original+'\n\n'+original),key()),/Each dated-review identity/);
    // Retired the same-Store foreign-marker collision story: another native
    // unit has no global tag registry. Local duplicate/withdrawal rules remain.
    e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',overview+'\n\nThe earlier preparation record remains available in history; this presentation no longer requests a scheduled review.'),key());const r=e.review(w.token,'Remove review','The represented matter no longer needs this scheduled check.',[],key());
    assert.equal(r.datedReviewWarnings[0].tag,tag.id);assert.equal(e.store.get(tag.data.current)!.state,'pending');e.publish(w.token,r.token,key());assert.equal(e.store.get(tag.data.current)!.state,'withdrawn');assert.equal(e.tasks.launchDatedReview(m.memoir,key()).task,null);
  }finally{e.close();}
});

test('rescheduling an assigned tag preserves its fixed task and serializes the successor generation',()=>{
  const {e,m,setTime}=fixture();try{
    save(e,m.memoir,m.index,body);const t=e.tasks.launchDatedReview(m.memoir,key()),assigned=e.store.get(t.task!)!.data.datedReview,old=e.store.get(assigned)!.data;
    save(e,m.memoir,m.index,e.store.get(m.index)!.data.body.replace('#remind/2026-10-07','#remind/2026-10-08'));
    const current=e.store.list('dated-tag')[0].data.current;assert.notEqual(current,assigned);assert.deepEqual(e.store.get(assigned)!.data,old);
    setTime('2026-10-09T12:00:00.000Z');assert.equal(e.tasks.launchDatedReview(m.memoir,key()).task,null);
    finish(e,t.task!);assert.equal(e.store.get(current)!.state,'pending');const next=e.tasks.launchDatedReview(m.memoir,key());assert.equal(e.store.get(next.task!)!.data.datedReview,current);
  }finally{e.close();}
});

test('removing a claimed tag never cancels its task; a stopped generation never retries',()=>{
  const {e,m}=fixture();try{
    save(e,m.memoir,m.index,body);const t=e.tasks.launchDatedReview(m.memoir,key()),w=begin(e,t.task!);
    save(e,m.memoir,m.index,overview+'\n\nThe workshop retains historical preparation records.');assert.equal(e.tasks.datedReviewRead(w.token).current.present,false);assert.equal(e.tasks.status(t.task!).state,'running');
    const p=e.tasks.stopPreview(w.token,t.task!,key());e.tasks.stopConfirm(w.token,p.token,key());e.tasks.confirmCessation(t.task!);
    const review=e.store.get(e.store.get(t.task!)!.data.datedReview)!;assert.equal(review.state,'finished');assert.equal(review.data.taskState,'stopped');assert.equal(e.tasks.launchDatedReview(m.memoir,key()).task,null);
  }finally{e.close();}
});

test('a damaged canonical ancestor halts dated review without delivery, editing or invented completion',()=>{
  const f=fixture(),{m}=f;let e=f.e;try{
    save(e,m.memoir,m.index,body);
    const task=e.tasks.launchDatedReview(m.memoir,key()),reviewer=begin(e,task.task!);
    // Corrupt only the published parent; no audit establishes the stop beforehand.
    const index=e.store.get(m.index)!;index.data.parent='p_missing_ancestor';index.data.revision=contentRevision(index.data);e.store.put(index);
    const retained=()=>({task:e.store.get(task.task!),generation:e.store.get(e.store.get(task.task!)!.data.datedReview),drafts:e.store.list('draft'),publications:e.store.list('publication'),damaged:e.store.get(m.index)});
    const credits=()=>e.store.db.prepare('SELECT * FROM credits WHERE session=?').all(reviewer.session);
    const deliveries=()=>e.store.db.prepare("SELECT count(*) n FROM events WHERE type='page_delivered' AND json_extract(data,'$.page')=?").get(m.index)!.n;
    const before=retained(),beforeCredits=credits(),beforeDeliveries=deliveries();
    assert.equal(e.store.list('incident').length,0);assert.equal(e.tasks.failureNotices(f.s.token).items.length,0);
    assert.throws(()=>e.read(reviewer.token,m.index),{code:'integrity_halt'});
    const incidents=e.store.list('incident'),notices=retainedNotices(e,f.a.account),halt=e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get();
    assert.equal(incidents.length,1);assert.equal(incidents[0].data.kind,'published-integrity');
    assert.deepEqual(incidents[0].data.evidence,{page:m.index,code:'canonical_parent_unavailable',target:'p_missing_ancestor'});
    assert.equal(notices.length,1);assert.equal(notices[0].data.incident,incidents[0].id);assert.ok(halt);assert.equal(JSON.parse(String(halt.value)).incident,incidents[0].id);
    const blocked=()=>{
      assert.throws(()=>e.read(reviewer.token,m.index),{code:'memoir_unavailable'});
      assert.throws(()=>e.draft(reviewer.token,m.index,markdown('Index',overview+'\n\nAn unsupported outcome.'),key()),{code:'memoir_unavailable'});
      assert.throws(()=>e.tasks.finish(reviewer.token,'unable','Canonical context unavailable; no correction made.',key()),{code:'memoir_unavailable'});
      assert.deepEqual(retained(),before);assert.deepEqual(credits(),beforeCredits);assert.equal(deliveries(),beforeDeliveries);
      assert.deepEqual(e.store.list('incident'),incidents);assert.throws(()=>e.tasks.failureNotices(f.s.token),{code:'memoir_unavailable'});assert.deepEqual(retainedNotices(e,f.a.account),notices);assert.deepEqual(e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get(),halt);
    };
    blocked();e.close();e=new Engine(f.path,undefined,{unit:f.unit});attachFixtureResources(e,f.hostPath);blocked();
  }finally{e.close();}
});

test('dispatcher sleeps, recovers missed publications and respects actual deadline timers',async()=>{
  const {e,m,setTime}=fixture('2026-10-06T23:59:59.975Z');const errors:unknown[]=[],ran:string[]=[];
  const supervisor=dispatcher(e,m.memoir,async task=>{ran.push(task);finish(e,task);},(_,error)=>errors.push(error));
  try{
    await supervisor.reconcile();await supervisor.idle();const reads=e.store.reads,writes=e.store.writes;await new Promise(r=>setTimeout(r,15));assert.equal(e.store.reads,reads);assert.equal(e.store.writes,writes);
    save(e,m.memoir,m.index,body);await new Promise(r=>setImmediate(r));await supervisor.idle();assert.equal(ran.length,0);
    setTime('2026-10-07T00:00:00.000Z');await new Promise(r=>setTimeout(r,45));await supervisor.idle();assert.equal(ran.length,1);assert.deepEqual(errors,[]);assert.equal(e.editor.eligibility(m.memoir).eligible,false);
  }finally{supervisor.dispose();e.close();}
});

test('dispatcher retains a funding-blocked deadline and drains an admission wake during callback settlement',async()=>{
  const {e,m}=fixture();const errors:unknown[]=[],ran:string[]=[];let first=true;
  const supervisor=dispatcher(e,m.memoir,async task=>{
    ran.push(task);if(first){first=false;e.notifyResourceChange();throw new MemoirError('usage_unknown','Concurrent usage.');}finish(e,task);
  },(_,error)=>errors.push(error));
  try{
    save(e,m.memoir,m.index,body);e.store.put(row('budget',`budget:${m.memoir}`,m.memoir,{balance:0}));await supervisor.reconcile();await supervisor.idle();assert.equal(ran.length,0);assert.equal(e.store.list('dated-review')[0].state,'pending');
    const writes=e.store.writes;await new Promise(r=>setTimeout(r,15));assert.equal(e.store.writes,writes);
    e.fund(m.memoir,10000,key());await supervisor.idle();assert.equal(ran.length,2);assert.equal(ran[0],ran[1]);assert.deepEqual(errors,[]);
  }finally{supervisor.dispose();e.close();}
});


test('pre-feature plain tags enroll on their next publication without fabricating older review records',()=>{
  const {e,m}=fixture();try{
    const old=e.store.get(m.index)!;old.data.body=body;e.store.put(old);
    assert.equal(e.tasks.datedReviewStatus(m.memoir).review,null);save(e,m.memoir,m.index,body);
    assert.equal(e.store.list('dated-review').length,1);assert.ok(e.tasks.launchDatedReview(m.memoir,key()).task);
  }finally{e.close();}
});

test('two host connections share one durable claim; stale publication leaves dates unchanged',()=>{
  const {e,m,path,hostPath}=fixture();let second:Engine|undefined;try{
    save(e,m.memoir,m.index,body);const w=worker(e,m.memoir);prepare(e,w.token,m.index);
    const old=e.store.list('dated-tag')[0],text=e.store.get(m.index)!.data.body;
    e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',text.replace('#remind/2026-10-07','#remind/2026-10-08')),key());
    const r=e.review(w.token,'Reschedule','Fictional adjustment.',[],key());save(e,m.memoir,m.index,text+'\n\nThe workshop has a new preparation note.');
    assert.throws(()=>e.publish(w.token,r.token,key()),/stale_review/);assert.equal(e.store.get(old.id)!.data.date,'2026-10-07');assert.equal(e.store.list('dated-review').length,1);
    second=new Engine(path,undefined,{unit:e.store.unit});attachFixtureResources(second,hostPath);const op=key(),first=e.tasks.launchDatedReview(m.memoir,op);assert.deepEqual(second.tasks.launchDatedReview(m.memoir,op),first);assert.equal(second.tasks.launchDatedReview(m.memoir,key()).task,null);
  }finally{second?.close();e.close();}
});

test('identity loss during rewriting is exposed before any pending care is withdrawn',()=>{
  const {e,m}=fixture();try{
    save(e,m.memoir,m.index,body);const old=e.store.list('dated-tag')[0];const w=worker(e,m.memoir);prepare(e,w.token,m.index);
    e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',stripReviewMarkers(e.store.get(m.index)!.data.body)),key());
    const r=e.review(w.token,'Rewrite','Fixture accidentally omitted the marker.',[],key());assert.equal(r.datedReviewWarnings[0].tag,old.id);assert.match(r.datedReviewWarnings[0].warning,/Keep its identity/);assert.equal(e.store.get(old.data.current)!.state,'pending');
    e.revertDraft(w.token,m.index,key());assert.equal(e.store.get(old.data.current)!.state,'pending');
  }finally{e.close();}
});

test('review identity follows structural rename and reviewed retirement while its assigned snapshot stays fixed',()=>{
  const {e,m}=fixture();try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);
    e.prepareEdit(w.token,e.store.unit.ordinary.root);const page=e.draft(w.token,null,markdown('Preparations',body),key()).page;
    e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',overview+'\n\n[[preparations]] holds the current preparations.\n\n'+'Context for the workshop. '.repeat(340)),key());
    e.prepareEdit(w.token,page);const first=e.review(w.token,'Seed structure','Fictional structural fixture.',[],key());e.publish(w.token,first.token,key());e.tasks.finish(w.token,'success','Saved.',key());
    const due=e.tasks.launchDatedReview(m.memoir,key()),generation=e.store.get(due.task!)!.data.datedReview,assigned=e.store.get(generation)!.data;
    const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!,structural=begin(e,task);
    prepare(e,structural.token,page);e.tasks.scratchpad(structural.token,'Preserve preparations and their review identity while shortening the oversized index.',key());
    const checks={original:'Checked the original fictional pages.',preservation:'Preserve their useful content and review identity.',connections:'Keep the memoir connected without stale local links.'};
    function approve(r:ReturnType<Engine['review']>){
      const reviewer=begin(e,r.reviewers![0]);const packet=e.reviewStage(reviewer.token);
      function read(version:'old'|'proposed',id:string){let out=e.reviewPage(reviewer.token,version,id);if(out.status==='withheld'){for(const p of out.missing!)read(version,p.id);out=e.reviewPage(reviewer.token,version,id);}assert.ok(['delivered','already_delivered'].includes(out.status));}
      for(const v of ['old','proposed'] as const)for(const p of packet[v])read(v,p.id);
      e.reviewVerdict(reviewer.token,r.token,true,checks,key());e.tasks.finish(reviewer.token,'success','Compared the exact stage.',key());
    }
    e.reorganizationCheck(structural.token,checks,key());e.reorganizationProtect(structural.token,[m.index,page],false,key());e.prepareEdit(structural.token,m.index);e.prepareEdit(structural.token,page);e.renamePage(structural.token,page,'Exhibition preparations',key());
    const rename=e.review(structural.token,'Rename','Retain the same subject and scheduled review.',[],key());approve(rename);e.publish(structural.token,rename.token,key());e.tasks.inspectResult(structural.token,rename.reviewers![0]);
    assert.deepEqual(e.store.get(generation)!.data,assigned);assert.equal(e.store.list('dated-tag')[0].data.page,page);
    prepare(e,structural.token,m.index);prepare(e,structural.token,page);e.reorganizationCheck(structural.token,checks,key());e.reorganizationProtect(structural.token,[m.index,page],false,key());
    e.prepareEdit(structural.token,m.index);e.draft(structural.token,m.index,markdown('Index',e.store.get(page)!.data.body),key());e.prepareEdit(structural.token,page);e.retirePage(structural.token,page,key());
    e.prepareEdit(structural.token,page);const retire=e.review(structural.token,'Consolidate','Preserve the complete preparation on the index and retire its former container.',[],key());approve(retire);e.publish(structural.token,retire.token,key());e.tasks.inspectResult(structural.token,retire.reviewers![0]);e.tasks.finish(structural.token,'success','Consolidated the useful preparation.',key());
    assert.equal(e.store.get(page)!.state,'retired');assert.equal(e.store.list('dated-tag')[0].data.page,m.index);assert.deepEqual(e.store.get(generation)!.data,assigned);
    const review=begin(e,due.task!);assert.equal(e.tasks.datedReviewRead(review.token).current.page,'index');assert.equal(e.tasks.datedReviewRead(review.token).assigned.page,page);
  }finally{e.close();}
});
