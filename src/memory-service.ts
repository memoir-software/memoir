import {serviceFailure,emergencyHalted,unavailableMessage} from './availability.ts';
import {configuredUpdates} from './update-availability.ts';
import type {UpdateAvailability} from './update-availability.ts';
import type {DelegatedConfiguration} from './delegated-read-auth.ts';
import {loadPrivateReadingConfiguration} from './delegated-config.ts';
/** Loopback memoir server. Its one command and authentication surface is
 * `POST /v1/commands`; every caller, including the Memoir MCP client, is a
 * client of it. No MCP, OAuth, icons or other route. */
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {statSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import type {Engine} from './engine/core.ts';
import {openUnitEngine} from './unit-engine.ts';
import {release,version} from './release.ts';
import {requireCurrentTeaching,InstalledTeachingMismatchError,installedTeachingMismatch} from './memory-connection.ts';
import {endWaits} from './batch-wait.ts';
import {createCommandEndpoint,commandPath} from './command-endpoint.ts';
import {openHostStateFile} from './host-state-file.ts';
import type {HostState} from './host-state.ts';

export function createMemoryService(engine:Engine,options:{updates?:UpdateAvailability;testMode?:boolean;delegated?:DelegatedConfiguration}={}) {
  requireCurrentTeaching(engine);
  const commands=createCommandEndpoint(engine,options);
  const send=(res:ServerResponse,status:number,body:unknown)=>{
    res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'});
    res.end(JSON.stringify(body));
  };
  async function handle(req:IncomingMessage,res:ServerResponse) {
    engine.store.requireActiveUnit();
    if(emergencyHalted(engine.store)){send(res,503,{error:'memoir_unavailable',message:unavailableMessage});return;}
    if(req.url===commandPath){await commands(req,res);return;}
    send(res,404,{error:'unavailable'});
  }
  const server=createServer({requestTimeout:30_000,headersTimeout:10_000,maxHeaderSize:8192},(req,res)=>{
    void handle(req,res).catch(error=>{const {status,...body}=serviceFailure(engine.store,error,'service');if(!res.headersSent)send(res,status,body);else res.destroy();});
  });
  server.maxConnections=64;
  server.on('close',()=>{void options.updates?.close();});
  return server;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  // Administrative stderr reports only fixed categories and guidance. Raw
  // exceptions can contain private paths, configuration, credentials or content.
  const failures={
    arguments:'Usage: node src/memory-service.ts --unit EXISTING_PRIVATE_UNIT_DIRECTORY [PORT] [--host-state EXISTING_PRIVATE_HOST_STATE.sqlite [--test-mode]]. Test mode requires the explicit host store.',
    unit_directory:'Check that the selected unit directory exists and is accessible to the service identity.',
    host_state:'Check the explicit host-state file, its private permissions and its host-only format. Startup never creates or adopts a missing host store.',
    unit_admission:'Check the unit descriptor, storage, current host placement and holds. Use docs/unit-setup.md for private unit inspection; startup never activates a copied or held placement.',
    search_index:'Search indexing could not initialize. Preserve private state for administrator investigation.',
    reading_configuration:'Check the MEMOIR_DELEGATED_CONFIGURATION private file and its referenced reading authority. See docs/delegated-reading.md.',
    update_configuration:'Check the MEMOIR_UPDATE_CONFIGURATION private file and update sidecar. See docs/update-availability.md.',
    service_setup:'Command service setup failed. Preserve private state for administrator investigation.',
    listen:'Check the local listening port and the service identity. Preserve private state if the cause is unclear.'
  };
  let stage:keyof typeof failures='arguments';
  let engine:Engine|undefined,host:HostState|undefined,updates:UpdateAvailability|undefined;
  const reportFailure=(error:unknown)=>{
    const teaching=error instanceof InstalledTeachingMismatchError;
    const occupied=stage==='listen'&&error instanceof Error&&'code' in error&&error.code==='EADDRINUSE';
    console.error(`Cannot start Memoir service [${teaching?'teaching_mismatch':occupied?'port_in_use':stage}]: ${teaching?installedTeachingMismatch:occupied?'The local listening port is already in use. Check for an existing reader before choosing another port.':failures[stage]}`);
    process.exitCode=1;
  };
  const closeFailedStartup=async()=>{
    for(const resource of [updates,engine,host])try{await resource?.close();}catch{
      console.error('Memoir service cleanup failed. Preserve private state for administrator investigation.');process.exitCode=1;
    }
  };
  try{
    const args=process.argv.slice(2);if(args.shift()!=='--unit')throw Error();
    const testMode=args.at(-1)==='--test-mode';if(testMode)args.pop();
    let hostPath:string|undefined;
    if(args.at(-2)==='--host-state'){hostPath=args.pop();args.pop();}
    const [path,portText='4319']=args,port=Number(portText);
    if(!path||!Number.isInteger(port)||port<0||port>65535||args.length>2||testMode&&!hostPath)throw Error();
    stage='unit_directory';if(!statSync(path).isDirectory())throw Error();
    stage='host_state';if(hostPath)host=openHostStateFile(resolve(hostPath));
    stage='unit_admission';
    engine=openUnitEngine(resolve(path));
    if(host)engine.attachFeedbackState(host);
    // Index current local pages at startup, then the pages this reader changes.
    stage='search_index';engine.enableSearchIndexing({catchUp:true});
    stage='reading_configuration';
    const delegated=process.env.MEMOIR_DELEGATED_CONFIGURATION===undefined?undefined:loadPrivateReadingConfiguration(process.env.MEMOIR_DELEGATED_CONFIGURATION,engine).delegated;
    if(process.env.MEMOIR_DELEGATED_CONFIGURATION!==undefined&&!delegated)throw Error();
    stage='update_configuration';
    updates=process.env.MEMOIR_UPDATE_CONFIGURATION===undefined?undefined:configuredUpdates(engine.databasePath,process.env.MEMOIR_UPDATE_CONFIGURATION);
    stage='service_setup';
    const server=createMemoryService(engine,{updates,testMode,delegated});
    server.on('error',error=>{reportFailure(error);void closeFailedStartup();});
    stage='listen';
    server.listen(port,'127.0.0.1',()=>console.error(`Memoir ordinary service listening on 127.0.0.1:${(server.address() as {port:number}).port}. ${JSON.stringify({release,version,feedback:testMode?'local_intake':'disabled'})}`));
    for(const signal of ['SIGINT','SIGTERM'] as const)process.once(signal,()=>{
      // Held waits answer now; the client waits through the restart if called again.
      endWaits();server.close(()=>{engine?.close();host?.close();});server.closeIdleConnections();
    });
  }catch(error){reportFailure(error);await closeFailedStartup();}
}
