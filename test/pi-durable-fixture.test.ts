import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeContext,type ToolResultMessage} from '@earendil-works/pi-ai';
import {durableScript,durableStep,fictionalModel} from './pi-durable-fixture.ts';

const result=(toolName:string,value:unknown,isError=false,toolCallId='call-0-fixture'):ToolResultMessage=>({
  role:'toolResult',toolName,toolCallId,isError,content:[{type:'text',text:JSON.stringify(value)}],timestamp:0
});
const input=(messages:ToolResultMessage[])=>normalizeContext({messages});

test('the durable actor rejects unexpected refusals, including withheld reads reported without isError',()=>{
  const actor=durableScript('index','Index'),model=fictionalModel('model-a');
  for(const refusal of [
    result('read',{error:'unavailable'},true),
    result('read',{status:'withheld',missing:[{page:'sys_report'}]}),
    result('draft_write',{error:'narrative'},true),
    result('draft_write',{error:'instructions_updated'},true)
  ])assert.throws(()=>actor(model,input([refusal])),/Unexpected durable fixture result/);
});

test('the update drill permits only one deferred draft at its intended position',()=>{
  const actor=durableScript('index','Index',{instructionUpdate:true}),model=fictionalModel('model-a');
  const prior=[result('read',{status:'delivered'}),result('read',{status:'delivered'}),result('read',{status:'delivered'}),result('edit_prepare',{})];
  const deferred=result('draft_write',{error:'instructions_updated'},true,'call-4-old-process');
  assert.doesNotThrow(()=>actor(model,input([...prior,deferred])));
  assert.throws(()=>actor(model,input([deferred])),/Unexpected durable fixture result/);
  assert.throws(()=>actor(model,input([...prior,deferred,deferred])),/Unexpected durable fixture result/);
  assert.throws(()=>actor(model,input([...prior,result('publication_commit',{error:'instructions_updated'},true)])),/Unexpected durable fixture result/);
});

test('guidance reads and deferred proposals do not move the shared crash boundary',()=>{
  const messages=[result('read',{status:'delivered'}),result('read',{status:'delivered'},false,'guidance-2-fixture'),result('draft_write',{error:'instructions_updated'},true)];
  assert.equal(durableStep(messages),1);
});
