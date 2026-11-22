/** Reuses the earlier OpenAI bridge's exact tokenizer, helper and no-retry contract. */
import {execFile} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {Tiktoken} from 'js-tiktoken/lite';
import cl100k from 'js-tiktoken/ranks/cl100k_base';
import {digest} from './store.ts';
import type {Embedding,EmbeddingProvider} from './embeddings.ts';
export interface OpenAISearchConfig {
  provider:'openai';model:'text-embedding-3-large';
  apiKeyCommand:string[];memoirs:string[];revision?:string;
}
// The vocabulary is bundled and pinned: token counting never downloads or sends text.
let tokenizer:Tiktoken|undefined;
export const countOpenAITokens=(text:string)=>(tokenizer??=new Tiktoken(cl100k)).encode(text,[],[]).length;
export class OpenAIEmbeddings implements EmbeddingProvider {
  readonly maxTokens=8192;readonly dimensions=3072;readonly identity:string;
  private command:string[];private memoirs:Set<string>;private closed=false;
  private tail:Promise<unknown>=Promise.resolve();private queued=0;
  private controller?:AbortController;
  private request:typeof fetch;
  constructor(config:OpenAISearchConfig,request:typeof fetch=fetch){
    this.request=request;
    if(config.provider!=='openai'||config.model!=='text-embedding-3-large'||
      !Array.isArray(config.apiKeyCommand)||!config.apiKeyCommand.length||
      config.apiKeyCommand.some(x=>typeof x!=='string'||!x)||!isAbsolute(config.apiKeyCommand[0])||
      !Array.isArray(config.memoirs)||config.memoirs.some(x=>typeof x!=='string'||!x)||
      (config.revision!==undefined&&typeof config.revision!=='string'))throw Error('search_configuration');
    this.command=[...config.apiKeyCommand];this.memoirs=new Set(config.memoirs);
    // Credentials/disclosure scope are operational; they must not invalidate vectors.
    this.identity=digest(JSON.stringify(['openai','https://api.openai.com/v1/embeddings',config.model,
      this.dimensions,'cl100k_base','js-tiktoken-1.0.21',this.maxTokens,config.revision??'']));
  }
  supportsMemoir(memoir:string){return this.memoirs.has(memoir);}
  embed(text:string,assertAccess:()=>void=()=>{}):Promise<Embedding>{
    if(this.closed||this.queued>=8)return Promise.reject(Error('search_busy'));
    this.queued++;
    const work=this.tail.then(()=>this.run(text,assertAccess));this.tail=work.catch(()=>{});
    return work.finally(()=>{this.queued--;});
  }
  private async run(text:string,assertAccess:()=>void):Promise<Embedding>{
    if(this.closed)throw Error('search_closed');
    assertAccess();
    const tokens=countOpenAITokens(text);
    if(tokens>this.maxTokens)return {tokens,oversized:true};
    if(!tokens)throw Error('search_empty_input');
    try{
      const key=await new Promise<string>((resolve,reject)=>{
        execFile(this.command[0],this.command.slice(1),{encoding:'utf8',timeout:10_000,maxBuffer:16_384},(error,stdout)=>{
          // Never propagate the subprocess error: it can contain stdout, stderr or argv.
          if(error||!stdout.trim())reject(Error('search_credential_unavailable'));else resolve(stdout.trim());
        });
      });
      if(this.closed)throw Error('search_closed');
      assertAccess();
      this.controller=new AbortController();
      const response=await this.request('https://api.openai.com/v1/embeddings',{
        method:'POST',redirect:'error',signal:AbortSignal.any([this.controller.signal,AbortSignal.timeout(30_000)]),
        headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},
        body:JSON.stringify({model:'text-embedding-3-large',input:text,dimensions:this.dimensions,encoding_format:'float'}),
      });
      if(!response.ok)throw Error('search_provider_unavailable');
      const result=await response.json() as any;
      if(result.model!=='text-embedding-3-large'||!Array.isArray(result.data)||result.data.length!==1||
        result.data[0].index!==0||result.usage?.prompt_tokens!==tokens||result.usage?.total_tokens!==tokens)
        throw Error('search_invalid_response');
      const vector=result.data[0].embedding;
      if(!Array.isArray(vector)||vector.length!==this.dimensions||vector.some(x=>typeof x!=='number'||!Number.isFinite(x)))
        throw Error('search_invalid_response');
      const norm=Math.sqrt(vector.reduce((sum:number,x:number)=>sum+x*x,0));
      if(!Number.isFinite(norm)||norm===0)throw Error('search_invalid_response');
      return {tokens,vector};
    }catch{
      // Provider bodies and network errors can contain private text or credentials.
      throw Error('search_unavailable');
    }finally{this.controller=undefined;}
  }
  close(){this.closed=true;this.controller?.abort();}
}
