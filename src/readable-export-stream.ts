/** The `readable_export` command operation: one account's complete readable
 * package, captured by a single read-only worker and streamed as framed files.
 * Content stays on disk until it is sent; nothing is held as one JSON body. */
import type {IncomingMessage,ServerResponse} from 'node:http';
import {realpathSync,mkdtempSync,rmSync,createReadStream} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {Readable} from 'node:stream';
import {createGzip} from 'node:zlib';
import {Worker} from 'node:worker_threads';
import type {Engine} from './engine/core.ts';
import {MemoirError} from './store.ts';
import {serviceFailure} from './availability.ts';

export const readableExportType='application/vnd.memoir-readable-export-1';
export function createReadableExportStream(engine:Engine){
  let capturing=false;
  async function capture(res:ServerResponse,credential:string,memoir:string|undefined,linkRoot:string,root:string) {
    if(capturing)throw Error('export_busy');capturing=true;
    let worker:Worker|undefined;
    try{
      worker=new Worker(new URL('./readable-export-worker.ts',import.meta.url),{workerData:{database:engine.databasePath,unit:engine.store.unit,credential,memoir,linkRoot,root}});
      const cancel=()=>{if(!res.writableFinished)void worker?.terminate();};res.once('close',cancel);
      try{return await new Promise<any>((resolve,reject)=>{
        worker!.once('message',m=>m?.ok?resolve(m):reject(typeof m?.code==='string'?new MemoirError(m.code,'Export could not complete.'):Error('export_capture')));
        worker!.once('error',()=>reject(Error('export_capture')));
        worker!.once('exit',()=>reject(Error('export_capture')));
      });}finally{res.off('close',cancel);await worker.terminate();}
    }finally{capturing=false;}
  }
  const send=(res:ServerResponse,status:number,body:unknown)=>{
    res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff',connection:'close'});
    res.end(JSON.stringify(body));
  };
  /** `authorized` is rechecked after capture: access can be revoked meanwhile. */
  return async(req:IncomingMessage,res:ServerResponse,token:string,args:Record<string,unknown>,authorized:()=>boolean)=>{
    if(Object.keys(args).some(k=>!['memoir','linkRoot'].includes(k))||(args.memoir!==undefined&&typeof args.memoir!=='string')||(args.linkRoot!==undefined&&typeof args.linkRoot!=='string')){
      send(res,400,{error:'invalid_request',message:'readable_export takes an optional memoir and linkRoot.'});return;
    }
    const scratch=realpathSync(mkdtempSync(join(tmpdir(),'memoir-readable-')));
    try{
      const root=join(scratch,'package');
      const {complete,files}=await capture(res,token,args.memoir as string|undefined,(args.linkRoot as string|undefined)??'',root);
      if(!authorized()){send(res,401,{error:'unauthorized'});return;}
      async function* transfer(){
        for(const file of files){
          const path=join(root,file.name);yield JSON.stringify(file)+'\n';
          yield* createReadStream(path,{highWaterMark:64*1024});
        }
        yield JSON.stringify({complete})+'\n';
      }
      // Compress the existing frames, not another archive or in-memory copy.
      // Decoding restores the original bytes before the receiver checks them.
      const gzip=(req.headers['accept-encoding']??'').split(',').some(value=>{
        const offer=/^gzip(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i.exec(value.trim());
        return offer&&(offer[1]===undefined||Number(offer[1])>0);
      });
      res.writeHead(200,{'content-type':readableExportType,'cache-control':'no-store','x-content-type-options':'nosniff',
        vary:'Accept-Encoding',...(gzip?{'content-encoding':'gzip'}:{})});
      const stream=Readable.from(transfer(),{objectMode:false});
      if(gzip)await pipeline(stream,createGzip({level:1,chunkSize:64*1024}),res);
      else await pipeline(stream,res);
    }catch(error){
      if(res.destroyed)return;
      const failure=(error as Error).message==='export_busy'?{status:503,error:'export_busy',message:'Another export is running.'}:serviceFailure(engine.store,error,'export');
      const {status,...body}=failure;if(!res.headersSent)send(res,status,body.error==='unavailable'?{error:'unavailable'}:body);else res.destroy();
    }
    finally{rmSync(scratch,{recursive:true,force:true});}
  };
}
