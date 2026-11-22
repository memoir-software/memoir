import test from 'node:test';
import assert from 'node:assert/strict';
import {newContextId,contextIdShape,contextIdFromText} from '../src/context-id.ts';

test('short generation and the shared parser accept issued context IDs only',()=>{
  assert.match(newContextId(),/^c-[a-z2-7]{6}$/);
  assert.equal(contextIdShape.test('c-abc237'),true);
  assert.equal(contextIdFromText('Context ID: c-abc237. Startup'),'c-abc237');
  assert.equal(contextIdFromText('Other output\nContext ID: c-abc237. Startup'),'c-abc237');
  for(const id of ['c-abc23','c-abc237a','c-ABC237','c-abc018','conv-abcdefghijklmnopqrst']){
    assert.equal(contextIdShape.test(id),false);
    assert.equal(contextIdFromText(`Context ID: ${id}. Startup`),undefined);
  }
  assert.equal(contextIdFromText('Conversation: c-abc237. Startup'),undefined);
});
