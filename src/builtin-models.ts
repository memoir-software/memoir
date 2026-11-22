import {builtinModels} from '@earendil-works/pi-ai/providers/all';
import {memoirOpenAIModels} from './openai-models.ts';

/** Trial hosts retain all Pi providers and share the native OpenAI catalog. */
export function memoirBuiltinModels() {
 const models=builtinModels();
 models.setProvider(memoirOpenAIModels().getProvider('openai')!);
 return models;
}
