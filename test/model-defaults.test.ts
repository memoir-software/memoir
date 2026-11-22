import test from 'node:test';
import assert from 'node:assert/strict';
import {loadRuntimeConfig,parseRuntimeConfig,workloadForRole} from '../src/runtime-config.ts';

test('runtime samples select Sol 6.2 medium for ordinary scribes, editors and reviewers',()=>{
 const config=loadRuntimeConfig(new URL('../runtime.json',import.meta.url));
 const keyed=loadRuntimeConfig(new URL('../runtime.api-keys.example.json',import.meta.url));
 assert.notEqual(keyed.workloads.scribe.connection,keyed.workloads.editor.connection);
 for(const workload of ['scribe','editor','reviewer','system-test'] as const){
  assert.deepEqual(keyed.workloads[workload],{
   ...config.workloads[workload],
   connection:workload==='scribe'||workload==='system-test'?'scribe-key':'editor-key',
  });
 }
 for(const role of ['report'] as const){
  assert.deepEqual(config.workloads[workloadForRole(role)],{connection:'personal-plan',model:'gpt-6.2-sol',thinkingLevel:'medium'});
 }
 assert.deepEqual(config.workloads[workloadForRole('editor')],{connection:'personal-plan',model:'gpt-6.2-sol',thinkingLevel:'medium'});
 assert.deepEqual(config.workloads.reviewer,{connection:'personal-plan',model:'gpt-6.2-sol',thinkingLevel:'medium'});
 assert.deepEqual(config.workloads['system-test'],{connection:'personal-plan',model:'gpt-5.6-luna',thinkingLevel:'medium'});
 assert.throws(()=>workloadForRole('external'),/internal_role_required/);
 const changed=structuredClone(config);changed.workloads.scribe.model='another-model';changed.workloads.scribe.thinkingLevel='low';
 assert.equal(parseRuntimeConfig(changed).workloads.scribe.model,'another-model');
 assert.throws(()=>parseRuntimeConfig({...config,connections:{'personal-plan':{...config.connections['personal-plan'],apiKey:'must-not-be-here'}}}),/connection_config/);
 assert.throws(()=>parseRuntimeConfig({...config,workloads:{...config.workloads,scribe:{...config.workloads.scribe,connection:'missing'}}}),/model_selection/);
});
