/** Provider boundary shared by whole-page search and explicit private warming. */
import {readFileSync} from 'node:fs';
import {LocalEmbeddings,type LocalSearchConfig} from './local-embeddings.ts';
import {OpenAIEmbeddings,type OpenAISearchConfig} from './openai-embeddings.ts';
export interface Embedding {tokens:number;vector?:number[];oversized?:boolean;}
export interface EmbeddingProvider {
  identity:string;maxTokens:number;dimensions:number;
  supportsMemoir?(memoir:string):boolean;
  embed(text:string,assertAccess?:()=>void):Promise<Embedding>;close():void;
}
export type SearchConfig=LocalSearchConfig|OpenAISearchConfig;
export function loadSearchConfig(database:string):SearchConfig|undefined{
  try{return JSON.parse(readFileSync(database+'.search.json','utf8'));}
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return undefined;throw Error('search_configuration');}
}
export function createEmbeddings(config:SearchConfig):EmbeddingProvider{
  if(config?.provider==='openai')return new OpenAIEmbeddings(config);
  if(config?.provider==='local-jina-v2-small-en')return new LocalEmbeddings(config);
  throw Error('search_configuration');
}
