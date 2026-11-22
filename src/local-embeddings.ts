/** Host-configured local embedding process, independent of Pi and all credentials. */
import {createHash} from 'node:crypto';
import {fork,type ChildProcess} from 'node:child_process';
import {readFileSync,statSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {digest} from './store.ts';
import type {Embedding,EmbeddingProvider} from './embeddings.ts';
export const modelRevision='523cadcb9c2e71c7153fc46016e1fe79acb4f58f';
export const modelFiles=['config.json','tokenizer.json','tokenizer_config.json','onnx/model_quantized.onnx'];
export interface LocalSearchConfig {provider:'local-jina-v2-small-en';modelDirectory:string;maxTokens?:number;}
export class LocalEmbeddings implements EmbeddingProvider {
  readonly identity:string;readonly maxTokens:number;readonly dimensions=512;
  private child?:ChildProcess;private pending?:{resolve:(value:Embedding)=>void;reject:(reason:Error)=>void;};
  private tail:Promise<unknown>=Promise.resolve();private queued=0;private idle?:NodeJS.Timeout;private closed=false;
  readonly config:LocalSearchConfig;private idleMs:number;
  constructor(config:LocalSearchConfig,idleMs=60_000){
    this.config=config;this.idleMs=idleMs;
    if(config.provider!=='local-jina-v2-small-en'||!isAbsolute(config.modelDirectory))throw Error('search_configuration');
    this.maxTokens=config.maxTokens??2048;
    if(!Number.isInteger(this.maxTokens)||this.maxTokens<16||this.maxTokens>2048)throw Error('search_configuration');
    // Hash exact local artifacts once on construction. Paths never identify vector compatibility.
    const hashes=modelFiles.map(file=>{const path=join(config.modelDirectory,file);if(!statSync(path).isFile())throw Error('search_model_missing');return createHash('sha256').update(readFileSync(path)).digest('hex');});
    this.identity=digest(JSON.stringify(['jina-v2-small-en','transformers.js-4.3.1','q8','mean-normalized',hashes,this.maxTokens]));
  }
  embed(text:string):Promise<Embedding>{
    if(this.closed||this.queued>=8)return Promise.reject(Error('search_busy'));
    this.queued++;
    const work=this.tail.then(()=>this.run(text));
    this.tail=work.catch(()=>{});
    return work.finally(()=>{this.queued--;if(!this.queued&&!this.closed){this.idle=setTimeout(()=>this.stop(),this.idleMs);this.idle.unref();}});
  }
  private run(text:string):Promise<Embedding>{
    if(this.closed)return Promise.reject(Error('search_closed'));
    clearTimeout(this.idle);
    if(!this.child){
      const child=fork(fileURLToPath(new URL('./local-embedding-worker.ts',import.meta.url)),[this.config.modelDirectory],{stdio:['ignore','ignore','ignore','ipc'],execArgv:[]});
      this.child=child;
      child.on('message',(result:any)=>{
        if(this.child!==child)return;
        const pending=this.pending;this.pending=undefined;
        if(!pending)return;
        if(result.error)pending.reject(Error('search_unavailable'));else pending.resolve(result);
      });
      const failed=()=>{if(this.child!==child)return;this.child=undefined;const pending=this.pending;this.pending=undefined;pending?.reject(Error('search_unavailable'));};
      child.on('error',failed);child.on('exit',failed);
    }
    return new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>{this.stop();},120_000);timeout.unref();
      this.pending={resolve:value=>{clearTimeout(timeout);resolve(value);},reject:error=>{clearTimeout(timeout);reject(error);}};
      const child=this.child!;
      child.send({text,maxTokens:this.maxTokens},error=>{if(error&&this.child===child){const pending=this.pending;this.pending=undefined;pending?.reject(Error('search_unavailable'));}});
    });
  }
  private stop(){clearTimeout(this.idle);const child=this.child;this.child=undefined;child?.kill();this.pending?.reject(Error('search_unavailable'));this.pending=undefined;}
  close(){this.closed=true;this.stop();}
}
