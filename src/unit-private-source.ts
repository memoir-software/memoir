/** Service-identity side of an administrator-selected private pull.
 * The installed launcher selects the profile. Stdin cannot select a unit,
 * process, filesystem path or destination. */
import {createReadStream} from 'node:fs';
import {dirname,basename,join,resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {pathToFileURL} from 'node:url';
import {readPrivateConfiguration,parsePrivateConfiguration} from './private-configuration.ts';
import {privateDirectory,privateFile} from './private-files.ts';
import {lifecycleFields} from './unit-lifecycle-contract.ts';
import {issuePrivateChallenge,preparePrivateHandover,confirmPrivateStage,retireUnitHandoverSource,type UnitHandoverPackage} from './unit-handover.ts';
import {readUnitHostOperation} from './unit-placement.ts';
import {fail} from './store.ts';

export async function servePrivateSource(profile:string,action:string,message:any,output:NodeJS.WritableStream) {
  const {source,request,...extra}=readPrivateConfiguration(profile);
  if(Object.keys(extra).length||typeof source!=='string'||resolve(source)!==source||
    !lifecycleFields(request,['memoir','operation','generation','successor','processesStopped'])||request.processesStopped!==true)
    fail('private_source_configuration');
  privateDirectory(source);
  if(action==='challenge'&&lifecycleFields(message,['phase'])&&['reserved','staged'].includes(message.phase))
    return issuePrivateChallenge(source,request,message.phase);
  if(action==='prepare')return preparePrivateHandover(source,request,message);
  if(action==='confirm')return confirmPrivateStage(source,request,message);
  if(action==='retire'&&message?.document?.operation===request.operation&&message?.document?.memoir===request.memoir)
    return retireUnitHandoverSource(source,message);
  if(action==='file'&&lifecycleFields(message,['commitment','index'])&&Number.isSafeInteger(message.index)&&message.index>=0){
    // Recheck the selected operation and its host-catalog commitment before reading.
    const ticket=issuePrivateChallenge(source,request,'staged');
    const pkg=readUnitHostOperation(source,request,'prepared') as UnitHandoverPackage;
    if(!pkg||JSON.stringify(ticket.challenge.signed)!==JSON.stringify(pkg.signed)||
      message.commitment!==pkg.signed.document.commitment||dirname(pkg.directory)!==join(source,'handover')||
      !/^snapshot-[a-f0-9-]{36}$/.test(basename(pkg.directory)))fail('private_source_snapshot');
    const file=pkg.signed.document.files[message.index];
    if(!file)fail('private_source_snapshot');
    const path=join(pkg.directory,file.path);privateFile(path);
    await pipeline(createReadStream(path),output);
    return;
  }
  fail('private_source_request');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    const [profile,action,...extra]=process.argv.slice(2);
    if(!profile||!action||extra.length)fail('private_source_request');
    const parts:Buffer[]=[];let size=0;
    for await(const chunk of process.stdin){size+=chunk.length;if(size>256*1024)fail('private_source_request');parts.push(chunk);}
    const result=await servePrivateSource(profile,action,parsePrivateConfiguration(Buffer.concat(parts).toString('utf8')),process.stdout);
    if(result!==undefined)console.log(JSON.stringify(result));
  }catch(error){
    console.error(JSON.stringify({error:(error as {code?:string}).code??'private_source_failed'}));process.exitCode=1;
  }
}
