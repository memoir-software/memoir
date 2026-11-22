import test from 'node:test';
import assert from 'node:assert/strict';
import type { Message } from '@earendil-works/pi-ai';
import { ContextAdmission, admissionRefusal } from '../src/context.ts';

const user=(content:string):Message=>({role:'user',content,timestamp:1});
test('context admission includes startup and new Unicode tool material before the next call',()=>{
  const admission=new ContextAdmission(10000,1000);
  assert.equal(admission.inspect([user('x'.repeat(10000))]).admitted,false);
  const prior=[user('Earlier material.')];admission.observe(prior,2000);
  const next=[...prior,user('漢字'.repeat(1500))];
  const result=admission.inspect(next);
  assert.equal(result.measuredTokens,2000);
  assert.ok(result.newMaterialAllowance>9000);
  assert.equal(result.admitted,false);
  assert.equal(next[1].content,'漢字'.repeat(1500));
});
test('context admission rejects replacement and unknown usage, and preserves response headroom',()=>{
  const admission=new ContextAdmission(10000,1000),messages=[user('Original page.')];
  for(const usage of [0,-1,NaN,Infinity,1.5])assert.throws(()=>admission.observe(messages,usage),/context_usage_unknown/);
  admission.observe(messages,9000);assert.equal(admission.inspect(messages).admitted,false);
  assert.throws(()=>admission.inspect([]),/context_integrity/);
  assert.throws(()=>admission.inspect([user('Summary.')]),/context_integrity/);
  for(const ceiling of [0,-1,NaN,Infinity,1.5])assert.throws(()=>new ContextAdmission(ceiling,1),/run_limits/);
});
test('a refused admission yields only its counts as a safe reason',()=>{
  const refused=new ContextAdmission(100000,4096).inspect([user('Private fictional preparation. '.repeat(3200))]);
  const cause=admissionRefusal({...refused,extra:'Private fictional preparation.'})!;
  assert.deepEqual(Object.keys(cause),['code','measuredTokens','newMaterialAllowance','inputAllowance','responseReserve','ceiling','shortfall','rule','change']);
  assert.equal(cause.shortfall,refused.inputAllowance+4096-100000+1);assert.ok(!JSON.stringify(cause).includes('Private'));
  assert.equal(admissionRefusal(new ContextAdmission(100000,4096).inspect([user('small')])),undefined,'admitted');
  for(const bad of [null,'context_admission',{...refused,ceiling:'100000'}])assert.equal(admissionRefusal(bad),undefined);
});
