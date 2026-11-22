import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {worker,attachFixtureResources} from './helpers.ts';
import {setupUnit} from './native-helpers.ts';
import {retainTrialResult} from '../tools/fictional-subscription-trial.ts';

test('the real-model trial records its failed run without an ordinary export',()=>{
 const {e,m,s,root:dir}=setupUnit(),host=attachFixtureResources(e,join(dir,'resources.sqlite'));e.attachFeedbackState(host);e.setResource('simulation',true);try{
  const w=worker(e,m.memoir);e.tasks.alarm(w.task,'Fictional unknown trial failure.');
  const result={run:'fictional-run',task:w.task,state:'fault' as const,calls:0,reason:'Fictional unknown trial failure.'};
  assert.equal(retainTrialResult(e,dir,s.token,m.memoir,w.task,result),false);
  const read=(file:string)=>JSON.parse(readFileSync(join(dir,file),'utf8'));
  assert.equal(read('result.json').reason,result.reason);
  assert.equal(read('result.json').status.state,'fault');
  assert.equal(read('failure-task.json').task.id,w.task);
  assert.equal(read('failure-task.json').incidents.items.length,1);
  assert.equal(read('failure-incidents.json')[0].record.data.reason,result.reason);
  assert.equal(read('acceptance.json').passed,false);
  assert.equal(existsSync(join(dir,'memory.json')),false,'failure evidence must not masquerade as an ordinary memory export');
 }finally{e.close();}
});
