/** Receives the `readable_export` command operation's framed files. Content
 * stays on disk, including Snapshot.json. */
import {closeSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {request as httpRequest,type IncomingMessage} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {createGunzip} from 'node:zlib';
import {pipeline} from 'node:stream/promises';
import type {AccountConnection} from './account-connection.ts';
import {fileDigest,type reserveExport} from './readable-export.ts';

export async function receiveReadablePackage(config:AccountConnection,target:ReturnType<typeof reserveExport>,memoir?:string,linkRoot=''){
  // Explicit foreground export uses an inactivity deadline, not a total-size deadline.
  // Never retry or fall back to the full in-memory JSON transport.
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  const touch=()=>{clearTimeout(timer);timer=setTimeout(()=>controller.abort(),30_000);};
  let fd:number|undefined,response:IncomingMessage|undefined,decoded:IncomingMessage|ReturnType<typeof createGunzip>|undefined;
  try{
    // Fetch's decompressor tolerates a missing gzip trailer. The ordinary Node
    // stream decoder is strict, so even a fully decoded but truncated response
    // cannot make an incomplete transfer look successful. No redirects/retries.
    response=await new Promise<IncomingMessage>((resolve,reject)=>{
      const request=new URL(config.endpoint).protocol==='https:'?httpsRequest:httpRequest;
      const req=request(config.endpoint,{method:'POST',signal:controller.signal,
        headers:{'content-type':'application/json','accept-encoding':'gzip',authorization:`Bearer ${config.credential}`}},resolve);
      req.once('error',reject);req.end(JSON.stringify({operation:'readable_export',...(memoir===undefined?{}:{memoir}),linkRoot}));
    });
    touch();
    if(response.statusCode===503)throw Error('export_busy');
    const encoding=response.headers['content-encoding'];
    if(response.statusCode!==200||response.headers['content-type']!=='application/vnd.memoir-readable-export-1'||(encoding!==undefined&&encoding!=='gzip'))throw Error('export_protocol');
    const gunzip=encoding==='gzip'?createGunzip({chunkSize:64*1024}):undefined;
    decoded=gunzip??response;
    const transfer=gunzip?pipeline(response,gunzip):undefined;
    // The iterator observes decoder errors; also await the pipeline before the
    // completion marker. Handle early rejection while the iterator is writing.
    transfer?.catch(()=>{});
    let header=Buffer.alloc(0),remaining=0,hash:ReturnType<typeof createHash>|undefined,expected='',complete:any;
    const files=new Set<string>();
    for await(const chunk of decoded){
      touch();let bytes=chunk as Buffer;
      while(bytes.length){
        if(complete)throw Error('export_protocol');
        if(fd!==undefined){
          const take=Math.min(remaining,bytes.length),part=bytes.subarray(0,take);writeFileSync(fd,part);hash!.update(part);remaining-=take;bytes=bytes.subarray(take);
          if(!remaining){closeSync(fd);fd=undefined;if(hash!.digest('hex')!==expected)throw Error('export_checksum');}
          continue;
        }
        const newline=bytes.indexOf(10),take=newline<0?bytes.length:newline;
        if(header.length+take>4096)throw Error('export_protocol');
        header=Buffer.concat([header,bytes.subarray(0,take)]);bytes=bytes.subarray(take+(newline<0?0:1));
        if(newline<0)continue;
        const record=JSON.parse(header.toString('utf8'));header=Buffer.alloc(0);
        if(Object.keys(record).length===1&&record.complete){complete=record.complete;continue;}
        if(Object.keys(record).length!==3||typeof record.name!=='string'||['Started.json','Complete.json','Failed.txt'].includes(record.name)||files.has(record.name)||
          !Number.isSafeInteger(record.bytes)||record.bytes<0||typeof record.sha256!=='string'||! /^[a-f0-9]{64}$/.test(record.sha256))throw Error('export_protocol');
        files.add(record.name);fd=target.open(record.name);remaining=record.bytes;hash=createHash('sha256');expected=record.sha256;
        if(!remaining){closeSync(fd);fd=undefined;if(hash.digest('hex')!==expected)throw Error('export_checksum');}
      }
    }
    await transfer;
    if(fd!==undefined||header.length||!complete||complete.format!=='memoir-readable-export-1'||(memoir!==undefined&&complete.memoir!==memoir)||
      !files.has('Start.md')||!files.has('Snapshot.json')||fileDigest(join(target.root,'Snapshot.json'))!==complete.snapshotSha256)throw Error('export_incomplete');
    target.write('Complete.json',JSON.stringify(complete,null,2)+'\n');return complete;
  }finally{clearTimeout(timer);if(fd!==undefined)closeSync(fd);controller.abort();decoded?.destroy();response?.destroy();}
}
