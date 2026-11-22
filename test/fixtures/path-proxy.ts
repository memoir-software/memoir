/** Fictional public-style front door: one path prefix per memoir, rewritten to a
 * switchable loopback upstream, the way an operator's reverse proxy routes
 * `/m/<name>/v1/commands` to one unit's `/v1/commands`. Not a product proxy.
 * Run as a script (`node test/fixtures/path-proxy.ts NAME UPSTREAM_FILE`) when the
 * test process itself blocks on synchronous CLI children; it then rereads the
 * upstream port from that file for each request. */
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
async function frontDoor(name:string,upstream:()=>number|undefined){
  const prefix=`/m/${name}`,seen:string[]=[];
  const server=createServer((req,res)=>{
    const url=req.url??'',port=upstream();seen.push(url);
    if(!url.startsWith(prefix+'/')||port===undefined){res.writeHead(404,{'content-type':'application/json'});res.end('{"error":"not_routed"}');return;}
    const {host:_,...headers}=req.headers;
    const forward=request({host:'127.0.0.1',port,method:req.method,path:url.slice(prefix.length),headers},reply=>{res.writeHead(reply.statusCode??502,reply.headers);reply.pipe(res);});
    forward.on('error',()=>{if(!res.headersSent){res.writeHead(502,{'content-type':'application/json'});res.end('{"error":"upstream_unavailable"}');}else res.destroy();});
    req.pipe(forward);
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  return {server,seen,address:`http://127.0.0.1:${(server.address() as {port:number}).port}${prefix}/v1/commands`};
}
export async function pathProxy(name:string){
  let upstream:number|undefined;const door=await frontDoor(name,()=>upstream);
  return {address:door.address,seen:door.seen,route:(port:number|undefined)=>{upstream=port;},
    close:()=>new Promise<void>(r=>{door.server.closeAllConnections();door.server.close(()=>r());})};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [name,file]=process.argv.slice(2);
  const door=await frontDoor(name,()=>{try{const port=Number(readFileSync(file,'utf8'));return Number.isInteger(port)&&port>0?port:undefined;}catch{return undefined;}});
  console.error(`path proxy listening at ${door.address}`);
  for(const signal of ['SIGINT','SIGTERM'] as const)process.once(signal,()=>{door.server.closeAllConnections();door.server.close();});
}
