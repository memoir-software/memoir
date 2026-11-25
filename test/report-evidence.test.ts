import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,worker,sendReport,prepare,workshopMarkdown} from './helpers.ts';
import {accountMonitor} from '../src/account-monitor.ts';
import {snapshotParts,storeEvidence} from '../src/readable-export.ts';

const key=()=>crypto.randomUUID();

test('only the chosen original or exact excerpt becomes readable at publication',()=>{
  const {e,m,s}=setup();
  try{
    const privateText='fictional excluded orchard parcel 826';
    const allowed='Blue receipts accompany approved returns.';
    const whole='The returns desk opens at ten.';
    const {batch,sources}=sendReport(e,s.token,'Report including '+privateText,{sources:[
      {title:'Bulletin '+privateText,content:allowed+' '+privateText},
      {title:'Opening times',content:whole}]});
    const member=e.createCredential(m.memoir,'Other member');
    const reader=e.contexts.open(member.token,key());prepare(e,reader.token,reader.entry);
    const w=worker(e,m.memoir,batch);
    const peer=worker(e,m.memoir);
    const hidden=(token:string,source:string)=>{
      assert.throws(()=>e.sourceRead(token,source),{code:'unavailable'});
      assert.throws(()=>e.sourceReadPart(token,source,0),{code:'unavailable'});
      assert.throws(()=>e.sourceLocate(token,source),{code:'unavailable'});
    };
    const safeViews=()=>{
      const snapshot=e.exportForAccount(member.token);
      const streamed=[...snapshotParts(snapshot,storeEvidence(e.store,snapshot))].join('');
      for(const value of [JSON.stringify(snapshot),streamed,
        JSON.stringify(accountMonitor(e,member.token,{view:'open'}))])
        assert.ok(!value.includes(privateText));
      for(const view of ['request','task','events'] as const)
        assert.throws(()=>accountMonitor(e,member.token,{view,id:view==='request'?batch:w.task}),{code:'unavailable'});
    };
    hidden(reader.token,sources[0]);hidden(peer.token,sources[0]);safeViews();
    assert.equal(e.sourceRead(w.token,sources[0]).content,allowed+' '+privateText);
    assert.throws(()=>e.sourceExcerpt(w.token,sources[0],'Bulletin','Invented claim.',key()),{code:'source_excerpt'});
    const op=key(),excerpt=e.sourceExcerpt(w.token,sources[0],'Returns bulletin',allowed,op).source;
    assert.equal(e.sourceExcerpt(w.token,sources[0],'Returns bulletin',allowed,op).source,excerpt);
    hidden(reader.token,excerpt);
    prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    e.draft(w.token,m.index,workshopMarkdown('Index',allowed+'[^a] '+whole+'[^b]\n\n[^a]: '+excerpt+'\n[^b]: '+sources[1]),key());
    const review=e.review(w.token,'Returns desk','Record supported handling instructions.',[excerpt,sources[1]],key());
    hidden(reader.token,excerpt);hidden(reader.token,sources[1]);safeViews();
    e.publish(w.token,review.token,key());
    prepare(e,reader.token,m.index);
    assert.equal(e.sourceReadReference(reader.token,m.index,'a').source.content,allowed);
    assert.equal(e.sourceRead(reader.token,sources[1]).content,whole);
    hidden(reader.token,sources[0]);hidden(reader.token,sources[2]);
    e.batches.confirm(w.token,{item:1,result:'saved',pages:[m.index],omitted:[{claim:privateText,reason:'Outside scope.'}]},key());
    e.tasks.scratchpad(w.token,'Scratchpad '+privateText,key());
    e.tasks.finish(w.token,'partial','Saved the permitted details; declined '+privateText,key());
    assert.throws(()=>e.tasks.history(reader.token,w.task),{code:'unavailable'});
    const event=Number(e.store.db.prepare('SELECT MIN(seq) AS seq FROM events WHERE subject=?').get(w.task)!.seq);
    assert.throws(()=>e.tasks.historyEvent(peer.token,w.task,event),{code:'unavailable'});
    assert.throws(()=>e.tasks.inspect(reader.token,w.task),{code:'unavailable'});
    for(const status of [e.tasks.inspect(s.token,w.task),e.tasks.inspectResult(peer.token,w.task,true)]){
      assert.equal(status.state,'finished');assert.equal(status.outcome,'partial');
      assert.deepEqual(status.publications,[e.store.list('publication',{parent:w.task})[0].id]);
      for(const field of ['assignment','scratchpad','handoff','completion','events','moreDetails'])
        assert.equal(Object.hasOwn(status,field),false);
      assert.ok(!JSON.stringify(status).includes(privateText));
    }
    assert.ok(e.batches.wait(s.token,batch).reply!.includes(privateText));
    safeViews();
  }finally{e.close()}
});
