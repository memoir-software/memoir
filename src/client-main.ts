/** node src/client-main.ts PRIVATE_CONFIG [--listen PORT | --state-for PRIOR_CONFIG]
 * Local stdio by default; optional hosted loopback adapter, same coordinator. */
import {createInterface} from 'node:readline';
import {loadClientConfiguration} from './client-config.ts';
import {createClientMcp,createClientService,clientDelivery} from './client-mcp.ts';
async function main() {
  const hosted=process.argv[3]==='--listen';
  const reuseState=process.argv[3]==='--state-for';
  if(process.argv.length!==(hosted||reuseState?5:3))throw Error('invalid_configuration');
  const config=loadClientConfiguration(process.argv[2],hosted,reuseState?process.argv[4]:undefined);
  if(hosted){
    const port=Number(process.argv[4]);if(!Number.isInteger(port)||port<0||port>65535)throw Error('invalid_configuration');
    const server=createClientService(config.bundles!,config);
    server.listen(port,'127.0.0.1',()=>process.stderr.write(`Memoir client listening on 127.0.0.1:${(server.address() as any).port}\n`));
    return;
  }
  const client=config.client!,rpc=createClientMcp(client,false),active=new Set<Promise<void>>();
  const respond=async(line:string)=>{
    let result;
    try{if(Buffer.byteLength(line)>4*1024*1024)throw Error();result=await rpc(JSON.parse(line));}
    catch{result={jsonrpc:'2.0',id:null,error:{code:-32700,message:'Invalid JSON-RPC input.'}};}
    if(result!==undefined)await new Promise<void>((resolve,reject)=>process.stdout.write(JSON.stringify(result)+'\n',error=>{
      if(error){reject(error);return;}if(result[clientDelivery])client.delivered(result[clientDelivery]);resolve();}));
  };
  for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
    const job=respond(line);active.add(job);void job.then(()=>active.delete(job),()=>{active.delete(job);process.exitCode=1;});
  }
  await Promise.allSettled(active);client.close();
}
main().catch(()=>{process.stderr.write('Memoir client could not start. Check the private configuration and connection access.\n');process.exitCode=1;});
