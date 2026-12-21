import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,worker,sendReport,prepare,workshopMarkdown} from './helpers.ts';
import {accountMonitor} from '../src/account-monitor.ts';
import {snapshotParts,storeEvidence} from '../src/readable-export.ts';
import {workerTools} from '../src/runner.ts';
import {MemoirError} from '../src/store.ts';
import {shortHandles} from '../src/handles.ts';

const key=()=>crypto.randomUUID();

test('a writer can recover a mixed submission without releasing an original to satisfy a citation or receipt',async()=>{
  const {e,m,s}=setup();
  try{
    const allowed='Weekday deliveries stop at noon.',secret='Fictional dispatch code 674',privateTitle='Fictional home address 704';
    const {batch,sources}=sendReport(e,s.token,'Save the weekday limit only.',{sources:[{title:privateTitle,content:allowed+' '+secret}]});
    const member=e.createCredential(m.memoir,'Courier'),reader=e.contexts.open(member.token,key());
    prepare(e,reader.token,reader.entry);
    const w=worker(e,m.memoir,batch),peer=worker(e,m.memoir);
    prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    const tools=workerTools(e,w.token,'report');
    const call=async(name:string,args:object)=>{
      const tool=tools.find(t=>t.name===name)!;
      return JSON.parse(((await tool.execute(key(),tool.prepareArguments!(args) as any)).content[0] as any).text);
    };
    const original=shortHandles(e.store,sources[0]);
    const draft=(id:string)=>call('draft_write',{page:'index',markdown:workshopMarkdown('Index',allowed+'[^a]\n\n[^a]: '+id)});
    const review=(sources:string[],evidencePassages:string[]=[])=>call('publication_review',{summary:'Delivery',explanation:'Retain the weekday limit.',sources,evidencePassages});
    await draft(original);
    for(const read of [false,true]){
      if(read){
        const whole=await call('source_read',{source:original});
        assert.equal(whole.citableHere,true);assert.match(whole.selection,/full title and text/);
        assert.match(whole.selection,/citableHere.*permission/);
      }
      await assert.rejects(review([]),(error:any)=>{
        assert.equal(error.code,'commit_evidence');const detail=JSON.parse(error.message);
        assert.deepEqual(detail.restricted,[original]);assert.equal(detail.reviewCreated,false);
        assert.match(detail.message,/full title and text/);assert.match(detail.message,/source_excerpt/);
        assert.deepEqual(detail.next,read?undefined:{operation:'source_read',arguments:{source:original}});
        return true;
      });
    }
    const located=await call('source_locate',{source:original});
    assert.match(located.selection,/full title and text/);
    assert.match((await call('source_read_part',{source:original})).selection,/full title and text/);
    const parent=await call('source_passage',{source:original,version:located.version,limit:allowed.length});
    assert.equal(parent.text,allowed);assert.match(parent.selection,/Restricted/);
    const excerpt=await call('source_excerpt',{source:original,title:'Dispatch notice',excerpt:parent.text});
    assert.notEqual(excerpt.source,original);
    const saved=await draft(excerpt.source);assert.deepEqual(saved.citedMoreOften.sources,[excerpt.source]);
    const selected=await call('source_locate',{source:excerpt.source});
    const valid=await call('source_passage',{source:excerpt.source,version:selected.version});
    assert.equal(valid.fullSourceCredit,false);
    await assert.rejects(review([excerpt.source],[valid.receipt,parent.receipt]),(error:any)=>{
      assert.equal(error.code,'source_passage_unread');assert.ok(error.message.includes(original));
      assert.match(error.message,/Leave out receipts for unselected sources/);assert.doesNotMatch(error.message,/Add .* to sources/);return true;
    });
    await assert.rejects(review([excerpt.source],[located.version]),{code:'source_passage_unread'});
    assert.equal(e.store.list('review').length,0);
    const checked=await review([excerpt.source],[valid.receipt]);
    assert.deepEqual(checked.evidencePassages.map((p:any)=>p.receipt),[valid.receipt]);
    if(checked.candidate[0].inspectionRequired)await call('publication_review_part',{token:checked.token,page:'index'});
    const commit=workerTools(e,w.token,'report',()=>{throw new MemoirError('context_delivery_full','refused');}).find(t=>t.name==='publication_commit')!;
    await assert.rejects(commit.execute(key(),{token:checked.token}),{code:'context_delivery_full'});
    assert.equal(e.store.list('publication').length,0);
    assert.equal(e.store.list('source').length,0);
    assert.equal((await call('publication_commit',{token:checked.token})).status,'published');
    assert.equal((await call('source_locate',{source:excerpt.source})).selection,undefined,'An admitted excerpt no longer carries the cached restriction.');
    prepare(e,reader.token,m.index);
    assert.equal(e.sourceReadReference(reader.token,m.index,'a').source.content,allowed);
    for(const token of [reader.token,peer.token])assert.throws(()=>e.sourceRead(token,sources[0]),{code:'unavailable'});
    const snapshot=e.exportForAccount(member.token);
    const exported=[...snapshotParts(snapshot,storeEvidence(e.store,snapshot))].join('');
    assert.ok(exported.includes(allowed));
    for(const privateValue of [privateTitle,secret])assert.ok(!exported.includes(privateValue));
  }finally{e.close()}
});

for(const mode of ['initial','handoff','draft handoff'])test(`excerpt guidance matches the read required for selection after checking the submission (${mode})`,()=>{
  const {e,m,s}=setup();
  try{
    const text='The workshop opens at noon.';
    const {batch,sources}=sendReport(e,s.token,'Save opening hours.',{sources:[{title:'Notice',content:text+' Private notes.'}]});
    const w=worker(e,m.memoir,batch);
    prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    const retained=mode==='draft handoff';
    if(retained)e.draft(w.token,m.index,workshopMarkdown('Index',text),key());
    if(mode!=='initial')e.tasks.handoff(w.token,'Verify the hours and select permitted evidence.',key());
    const n=mode==='initial'?w:e.tasks.start(w.task,key(),key());
    if(n!==w){
      prepare(e,n.token,n.entry);prepare(e,n.token,m.index);
      if(retained)e.draftRead(n.token,m.index);
      e.prepareEdit(n.token,m.index);
    }
    e.sourceRead(n.token,sources[0]);
    const op=key(),stage=()=>e.sourceExcerpt(n.token,sources[0],'Workshop notice',text,op);
    const result=stage(),excerpt=result.source;
    assert.deepEqual(stage(),result);
    assert.equal(result.readingCredit,false);assert.equal(result.publication,'pending');
    assert.match(result.selection,/only this ID.*publication_review.sources/);
    e.draft(n.token,m.index,workshopMarkdown('Index',text+'[^a]\n\n[^a]: '+excerpt),key());
    assert.deepEqual(e.draftCitations(n.token,0).citedMoreOften.sources,[excerpt]);
    const review=(receipts?:string[])=>e.review(n.token,'Hours','Keep the opening hours.',[excerpt],key(),receipts);
    if(mode==='initial'){
      assert.match(result.selection,/no extra read/i);assert.ok(review().token);
    }else{
      assert.match(result.selection,/This session follows a handoff.*Before review.*source_read.*evidencePassages/);
      assert.throws(review,{code:'source_unread'});
      if(retained){
        assert.equal(e.sourceRead(n.token,excerpt).content,text);
        assert.ok(review().token);
      }else{
        const part=e.sourcePassage(n.token,excerpt,e.sourceLocate(n.token,excerpt).version);
        assert.throws(review,{code:'source_unread'});
        assert.ok(review([part.receipt]).token);
      }
    }
  }finally{e.close()}
});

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
