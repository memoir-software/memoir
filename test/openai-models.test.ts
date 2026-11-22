import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateCost,getSupportedThinkingLevels} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import {memoirBuiltinModels} from '../src/builtin-models.ts';
import {memoirOpenAIModels} from '../src/openai-models.ts';

test('Sol 6.2 extends the pinned catalog without replacing existing models or allowing unknown models',()=>{
 const original=openaiProvider(),models=memoirOpenAIModels();
 for(const model of original.getAllModels!())assert.deepEqual(models.getAllModels().find(m=>m.id===model.id&&m.type===model.type),model);
 const sol=models.getModel('openai','gpt-6.2-sol')!;
 assert.equal(sol.api,'openai-responses');assert.equal(sol.baseUrl,'https://api.openai.com/v1');
 assert.equal(sol.contextWindow,1_050_000);assert.equal(sol.maxTokens,128_000);
 assert.ok(getSupportedThinkingLevels(sol).includes('medium'));
 assert.ok(!getSupportedThinkingLevels(sol).includes('off'));
 assert.deepEqual(sol.input,['text','image']);
 assert.equal(models.getModel('openai','gpt-6.2-nonexistent'),undefined);
 assert.equal(models.getModel('other-provider','gpt-6.2-sol'),undefined);
 assert.equal(models.getAllModels().filter(m=>m.id===sol.id).length,1);
 assert.equal(original.getModels().some(m=>m.id===sol.id),false,'The pinned provider is not mutated.');
 const usage=(input:number,output:number,cacheRead:number)=>({input,output,cacheRead,cacheWrite:0,totalTokens:input+output+cacheRead,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}});
 const near=(actual:number,expected:number)=>assert.ok(Math.abs(actual-expected)<1e-12,`${actual} versus ${expected}`);
 const short=calculateCost(sol,usage(100_000,10_000,100_000));
 near(short.input,.2);near(short.output,.1);near(short.cacheRead,.01);near(short.total,.31);assert.equal(short.cacheWrite,0);
 const long=calculateCost(sol,usage(200_000,10_000,100_000));
 near(long.input,.8);near(long.output,.15);near(long.cacheRead,.02);
});

test('trial hosts include Sol 6.2 while retaining other built-in providers',()=>{
 const models=memoirBuiltinModels();
 assert.ok(models.getModel('openai','gpt-6.2-sol'));
 assert.ok(models.getProviders().some(provider=>provider.id!=='openai'));
});
