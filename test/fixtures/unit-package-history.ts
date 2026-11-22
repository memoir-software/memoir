/** Scripted producer fixture, run from the extracted package. No inference. */
import assert from 'node:assert/strict';
import {openUnitEngine} from '../../src/unit.ts';
import {prepare,worker,markdown} from '../helpers.ts';

const key=()=>crypto.randomUUID(),e=openUnitEngine(process.argv[2]!);
try{
  const unit=e.store.unit!;e.fund(unit.memoir,100000,key());
  for(const [scope,page,prefix] of [[unit.memoir,unit.ordinary.root,'Ordinary'],[unit.editor.scope,unit.editor.root,'Private editor']]){
    const opening=prefix==='Ordinary'
      ? 'The workshop keeps this record of the fictional knowledge supplied for its work. The entries below distinguish successive contributions so that a later reader can recover both the current account and what was known earlier. Each statement remains attached to its original evidence rather than acquiring greater certainty simply because it has been repeated. New contributions extend this record without removing earlier testimony, and the retained revisions show how the account developed. Readers can use the source references to investigate a particular statement while keeping its place in the wider workshop record clear.'
      : 'The editor keeps this private record to carry fictional knowledge between editorial tasks. Its entries distinguish successive contributions and retain the evidence behind each one, so a later editor can reconsider an earlier conclusion without relying on an unfinished conversation. The record belongs to the private editorial audience; its presence does not authorize an ordinary reader to inspect the underlying reasoning or sources. Later contributions extend the account while preserving earlier testimony and its references. Retained revisions let an authorized editor recover what was known at each stage rather than assuming the latest wording has always been true.';
    const sources:string[]=[],revisions:string[]=[],publications:string[]=[],bodies:string[]=[];
    for(const version of [1,2]){
      const w=worker(e,scope,undefined,'report');prepare(e,w.token,page);e.prepareEdit(w.token,page);
      const original=`${prefix} exact evidence ${version}.`;
      const source=e.admitSource(scope,e.session(w.token).actor,`${prefix} fictional original ${version}`,original);
      sources.push(source);for(const retained of sources)e.sourceRead(w.token,retained);
      const body=opening+'\n\n'+sources.map((retained,i)=>`${prefix} fictional knowledge revision ${i+1}.[^original${i}]\n\n[^original${i}]: ${retained}`).join('\n\n');
      e.draft(w.token,page,markdown('Index',body),key());
      publications.push(e.publish(w.token,e.review(w.token,'Retain fictional knowledge','Scripted preservation fixture.',sources,key()).token,key()).publication);
      e.tasks.finish(w.token,'success','Fictional knowledge retained.',key());
      assert.equal(e.store.get(page)!.data.body,body,'publication preserves the exact cumulative prose and citations');
      assert.equal(e.store.get(source)!.data.content,original,'the original evidence is unchanged');
      assert.equal(e.store.get(w.task)!.state,'finished');
      revisions.push(e.store.get(page)!.data.revision);
      bodies.push(body);
    }
    assert.equal(new Set(revisions).size,2,'each scope has two distinct published revisions');
    assert.equal(new Set(publications).size,2,'each revision has its own publication');
    const history=e.store.list('revision',{parent:page}).filter(r=>r.memoir===scope);
    for(const [i,revision] of revisions.entries()){
      const retained=history.filter(r=>r.data.page.revision===revision&&r.data.reason===publications[i]);
      assert.equal(retained.length,1,'each published version remains in its own scope history');
      assert.equal(retained[0].data.page.body,bodies[i],'retained history keeps the exact earlier prose and citations');
    }
    for(const [i,source] of sources.entries())assert.equal(e.store.get(source)!.data.content,`${prefix} exact evidence ${i+1}.`);
  }
  const member=e.createCredential(unit.memoir,'Fictional ordinary participant'),s=e.contexts.open(member.token,key());prepare(e,s.token,s.entry);
  assert.throws(()=>e.read(s.token,unit.editor.root),{code:'unavailable'});
  const counts=Object.fromEntries(['source','revision'].map(kind=>[kind,e.store.list(kind).length]));
  assert.ok(counts.source>=4);assert.ok(counts.revision>=4);
  console.log(JSON.stringify({scripted:true,modelCalls:0,counts,privateEditorRefused:true}));
}finally{e.close();}
