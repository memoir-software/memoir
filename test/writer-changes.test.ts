import test from 'node:test';
import assert from 'node:assert/strict';
const wellFormed=(text:string)=>Buffer.from(text).toString()===text;
import {writerChanges} from '../src/writer-changes.ts';

test('complete contextual replacements preserve repeated text, whitespace, moves and Unicode',()=>{
  const first='The spare label is blue.\n';
  const middle=Array.from({length:40},(_,i)=>'Unchanged section '+i+'\n').join('');
  const old=first+middle+'The spare label is blue.\r\n\n😀 sample\n';
  const next=first.replace('blue','green')+middle+'😃 sample\n\nThe spare label is blue.\n';
  const changes=writerChanges(old,next,600);
  assert.ok(changes&&changes.length>1);
  let result=old;
  for(const change of [...changes].reverse()){
    assert.ok(wellFormed(change.beforeMarkdown)&&wellFormed(change.afterMarkdown));
    assert.ok(old.slice(0,change.offset).endsWith(change.preceding));
    assert.ok(old.slice(change.offset+change.beforeMarkdown.length).startsWith(change.following));
    assert.equal(old.slice(change.offset,change.offset+change.beforeMarkdown.length),change.beforeMarkdown);
    result=result.slice(0,change.offset)+change.afterMarkdown+result.slice(change.offset+change.beforeMarkdown.length);
  }
  assert.equal(result,next);
  assert.equal(writerChanges(old,next,3),undefined);
  assert.deepEqual(writerChanges(old,old,0),[]);
});

test('every accepted presentation reproduces its target without normalizing the Markdown',()=>{
  const variants=['',' ','\r\n','\n\n','abc','😀','😃','\u0301','a\n b \n','---\nrequires: []\n---\n','a\na\n'];
  for(const before of variants)for(const after of variants){
    const changes=writerChanges(before,after)!;
    let replay=before;
    for(const {offset,beforeMarkdown,afterMarkdown} of changes.toReversed()){
      assert.ok(wellFormed(beforeMarkdown)&&wellFormed(afterMarkdown));
      replay=replay.slice(0,offset)+afterMarkdown+replay.slice(offset+beforeMarkdown.length);
    }
    assert.equal(replay,after);
  }
});
