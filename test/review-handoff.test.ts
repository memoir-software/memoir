import {setupUnit as setup} from './native-helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {prepare,commissioned,worker,workshopMarkdown,source as admit} from './helpers.ts';
const key=()=>crypto.randomUUID();

test('a retained reorganization review expands candidate and warning text after handoff (#989)',()=>{
 const {e,m,s}=setup();try{
  const source=admit(e,s.token,'Fictional workshop notice','Drying finishes first. Access remains unconfirmed.');
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
  e.draft(seed.token,m.index,workshopMarkdown('Index',`Workshop instructions.\n\nDrying finishes first.[^a]\n\nAccess remains unconfirmed.[^a]\n\n[^a]: ${source}`),key());
  e.publish(seed.token,e.review(seed.token,'Seed','Fictional workshop notice.',[source],key()).token,key());
  e.tasks.finish(seed.token,'success','Seeded.',key());

  const w=commissioned(e,m.memoir,s.token,[m.index]);e.prepareEdit(w.token,m.index);
  e.draft(w.token,m.index,workshopMarkdown('Index',`Workshop instructions.\n\nDrying finishes first.[^a]\n\nAccess remains unconfirmed.\n\n[^a]: ${source}`),key());
  const first=e.review(w.token,'Review citations','Inspect a fictional citation removal.',[],key());
  assert.equal(first.warnings[0].passages.length,1);
  const reviewer=e.tasks.start(first.reviewers![0],key(),key());prepare(e,reviewer.token,reviewer.entry);
  const packet=e.reviewStage(reviewer.token);
  const read=(version:'old'|'proposed',page:string)=>{
    let result=e.reviewPage(reviewer.token,version,page);
    if(result.status==='withheld'){
      for(const required of result.missing!)read(version,required.id);
      result=e.reviewPage(reviewer.token,version,page);
    }
    assert.equal(result.status,'delivered');
  };
  for(const version of ['old','proposed'] as const)for(const page of packet[version])read(version,page.id);
  e.reviewVerdict(reviewer.token,first.token,false,{original:'Checked the notice.',preservation:'Recheck the citation removal.',connections:'Checked the connections.'},key());
  const second=e.publicationPrepare(w.token,'Review citations','Same candidate for another look.',[],key(),[],true);
  const prior=e.publicationReviewPart(w.token,second.token,0,16000,second.version);
  assert.equal(prior.complete,true);
  const delta=JSON.parse(prior.text);
  assert.equal(delta.comparedWithReview,delta.candidate[0].unchangedSince);
  assert.ok(delta.candidate[0].unchangedSince);
  assert.deepEqual(delta.warnings[0].passages,[]);assert.ok(delta.warningsUnchangedSince);
  // Repeated delivery in the same intact context keeps its compact form.
  assert.deepEqual(e.publicationReviewPart(w.token,second.token,0,16000,prior.version),prior);

  const previousSession=e.session(w.token).id;
  e.tasks.handoff(w.token,'Continue reviewing the retained stage.',key());
  const next=e.tasks.start(w.task,key(),key());
  prepare(e,next.token,next.entry);for(const page of next.required)prepare(e,next.token,page);
  assert.notEqual(e.session(next.token).id,previousSession);
  assert.throws(()=>e.publicationReviewPart(next.token,second.token,0,16000,prior.version),{code:'inspection_changed'});
  // A predecessor's partial offsets/version cannot stand for the expanded text.
  const start=e.publicationReviewPart(next.token,second.token,0,73);
  assert.notEqual(start.version,prior.version);assert.equal(start.complete,false);
  let text=start.text,offset=start.nextOffset,last=start;
  while(offset!==null){
    last=e.publicationReviewPart(next.token,second.token,offset,73,start.version);
    assert.equal(last.offset,text.length);text+=last.text;offset=last.nextOffset;
  }
  assert.equal(last.complete,true);assert.equal(text.length,start.totalCharacters);
  const full=JSON.parse(text);
  assert.match(full.candidate[0].markdown,/Access remains unconfirmed/);
  assert.equal(full.comparedWithReview,undefined);assert.equal(full.candidate[0].sincePreviousReview,undefined);
  assert.equal(full.candidate[0].unchangedSince,undefined);assert.equal(full.unchangedSince,undefined);
  assert.equal(full.warningsUnchangedSince,undefined);assert.equal(full.warnings[0].unchangedSince,undefined);
  assert.equal(full.warnings[0].passages.length,1);
  assert.match(full.warnings[0].passages[0].passage,/Access remains unconfirmed/);
  assert.equal(full.warnings[0].id,delta.warnings[0].id);
 }finally{e.close();}
});
