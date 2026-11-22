import test from 'node:test';
import assert from 'node:assert/strict';
import {createModels} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import {chatgptSubscriptionConnection} from '../src/chatgpt-connection.ts';
import {apiKeyConnection} from '../src/api-key-connection.ts';
const models=createModels();models.setProvider(openaiProvider());
const registered=models.getModel('openai','gpt-6.1-sol')!;

test('subscription binds route-specific ordinary capacity without changing the registry or API-key route',async()=>{
 for(const contextWindow of [500000,100000,undefined]){
  let streamed:any;
  const connection=chatgptSubscriptionConnection('/fictional',{models:{getModel:models.getModel.bind(models),streamSimple:(m)=>{streamed=m;return {} as any;}},
   accessToken:async()=>'fictional',listModels:async()=>[{slug:registered.id,name:registered.name,...(contextWindow===undefined?{}:{contextWindow})}]});
  const resolved=await connection.resolve(registered.id);
  assert.equal(resolved.model.contextWindow,contextWindow??registered.contextWindow);
  await resolved.stream(resolved.model,{messages:[]} as any);assert.equal(streamed,resolved.model);
  await assert.rejects(async()=>resolved.stream({...resolved.model,id:'other'},{messages:[]} as any),/connection_model_binding/);
  assert.equal(models.getModel('openai',registered.id),registered);
  assert.equal((await apiKeyConnection(models,'openai',async()=>'fictional').resolve(registered.id)).model,registered);
 }
});

test('subscription still requires catalog membership, supported model and supported endpoint',async()=>{
 const resolve=(catalog:any[],model:any)=>chatgptSubscriptionConnection('/fictional',{
  models:{getModel:()=>model,streamSimple:()=>{throw Error('must not dispatch');}},accessToken:async()=>'fictional',listModels:async()=>catalog,
 }).resolve(registered.id);
 await assert.rejects(resolve([],registered),/connection_model_unavailable/);
 await assert.rejects(resolve([{slug:registered.id}],undefined),/connection_model_unsupported/);
 await assert.rejects(resolve([{slug:registered.id}],{...registered,baseUrl:'https://invalid.invalid'}),/connection_endpoint_unsupported/);
});
