import {createModels} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';

/** Pi 1.2 predates Sol 6.2. Extend its catalog through the provider interface;
 * keep its serializer, authentication and transport unchanged. An upstream
 * entry takes precedence when Pi is upgraded.
 * https://developers.openai.com/api/docs/models/gpt-6.2-sol
 * Sol 6.2 retains Sol 6.1's token rates, long-input tiers and reasoning levels.
 */
export function memoirOpenAIModels() {
 const models=createModels(),provider=openaiProvider();
 const catalog=provider.getModels();
 if(catalog.some(model=>model.id==='gpt-6.2-sol'))models.setProvider(provider);
 else {
  const previous=catalog.find(model=>model.id==='gpt-6.1-sol');
  if(!previous)throw new Error('openai_sol_catalog_missing');
  const sol={...structuredClone(previous),id:'gpt-6.2-sol',name:'GPT-6.2 Sol',contextWindow:1_050_000,maxTokens:128_000};
  models.setProvider({...provider,getModels:()=>[...catalog,sol],getAllModels:()=>[...(provider.getAllModels?.()??catalog),sol]});
 }
 return models;
}
