/** Explicit temporary proof responder; never a memoir/content service. It listens
 * on a separately selected loopback address. The reservation names the public
 * address the operator routes to it during handover; the proof binds that one. */
import {createServer,type ServerResponse} from 'node:http';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readPrivateConfiguration,publicSigningKey,validateSigningKey,parsePrivateConfiguration} from './private-configuration.ts';
import {privateDirectory} from './private-files.ts';
import {inspectUnitHostReservation,readUnitHostOperation} from './unit-placement.ts';
import {answerUnitHandoverChallenge} from './unit-handover.ts';
import {sameLifecycle,lifecycleFields} from './unit-lifecycle-contract.ts';
import {fail} from './store.ts';

function configuredListener(directory:string,listen:string){
  let url:URL;try{url=new URL(listen);}catch{fail('handover_listener_endpoint');}
  if(url.protocol!=='http:'||!['127.0.0.1','[::1]'].includes(url.hostname)||!url.port||Number(url.port)<1||
    url.username||url.password||url.search||url.hash||url.href!==listen)fail('handover_listener_endpoint');
  privateDirectory(directory);const raw=readPrivateConfiguration(join(directory,'handover-in','reservation.json'));
  if(!lifecycleFields(raw,['memoir','operation','predecessor','successor','privateKey']))fail('handover_reservation_mismatch');
  const {privateKey,...reservation}=raw;validateSigningKey(privateKey,true);
  const selector={memoir:raw.memoir,generation:raw.successor?.generation},host=inspectUnitHostReservation(directory,selector);
  if(raw.successor?.placement!==host.placement.placement||
    !sameLifecycle(publicSigningKey(privateKey),raw.successor?.publicKey)||
    !sameLifecycle(readUnitHostOperation(directory,selector,'reservation'),reservation))fail('handover_reservation_mismatch');
  return url;
}
export function createUnitHandoverService(directory:string,listen:string){
  const url=configuredListener(directory,listen),target=url.pathname;
  const send=(res:ServerResponse,status:number,value:unknown)=>{
    res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(value));
  };
  const server=createServer({requestTimeout:30_000,headersTimeout:10_000,maxHeaderSize:8192},(req,res)=>{
    void (async()=>{
      if(req.method!=='POST'||req.url!==target||req.headers['content-type']!=='application/json'||req.headers.authorization!==undefined||req.headers.cookie!==undefined||req.headers.origin!==undefined||req.headers.dpop!==undefined){send(res,400,{error:'handover_request'});return;}
      const chunks:Buffer[]=[];let bytes=0;
      for await(const chunk of req){bytes+=chunk.length;if(bytes>256*1024){send(res,413,{error:'handover_request'});return;}chunks.push(chunk);}
      // Revalidate the reservation before each proof. The submitted challenge
      // can never choose or relabel the reserved public address.
      configuredListener(directory,listen);
      const challenge=parsePrivateConfiguration(Buffer.concat(chunks).toString('utf8'));
      send(res,200,answerUnitHandoverChallenge(directory,challenge));
    })().catch(()=>{if(!res.headersSent)send(res,400,{error:'handover_request'});else res.destroy();});
  });
  server.maxConnections=64;
  return {server,listen:()=>server.listen(Number(url.port),url.hostname==='[::1]'?'::1':url.hostname)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    const [directory,address,...extra]=process.argv.slice(2);if(!directory||!address||extra.length)fail('usage');
    const {server,listen}=createUnitHandoverService(directory,address);
    server.on('error',()=>{console.error('Handover proof responder could not listen. Preserve the reservation and inspect its selected endpoint.');process.exitCode=1;});
    server.on('listening',()=>console.error(`Memoir handover proof responder listening at ${address}. Route the reserved public address here. No memoir service is active here.`));
    for(const signal of ['SIGINT','SIGTERM'] as const)process.once(signal,()=>{server.close();server.closeIdleConnections();});
    listen();
  }catch{console.error('Cannot start handover proof responder. Usage: node src/unit-handover-service.ts PRIVATE_RESERVED_DEST LOOPBACK_LISTEN_ADDRESS. Preserve the reservation and host evidence; inspect before same-input retry.');process.exitCode=1;}
}
