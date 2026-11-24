/** Private operator on the destination. OpenSSH authenticates the selected
 * hosts; Memoir independently authenticates the placements and the bytes. */
import {spawnSync} from 'node:child_process';
import {closeSync,existsSync,mkdirSync,mkdtempSync,openSync} from 'node:fs';
import {dirname,join,resolve,posix} from 'node:path';
import {pathToFileURL} from 'node:url';
import {privateDirectory,privateFile} from './private-files.ts';
import {readPrivateConfiguration,parsePrivateConfiguration} from './private-configuration.ts';
import {answerPrivateChallenge,inspectPrivatePackage,stageUnitHandover,activatePrivateHandover,type UnitHandoverPackage} from './unit-handover.ts';
import {lifecycleFields} from './unit-lifecycle-contract.ts';
import {fail} from './store.ts';

interface Transport {
  host:string;user:string;port:number;identityFile:string;knownHosts:string;
  source:string;sourceRequest:string;sourceScratch:string;sourceNode:string;sourceAdmin:string;
}
function transport(path:string):Transport {
  const c=readPrivateConfiguration(path);
  if(!lifecycleFields(c,['host','user','port','identityFile','knownHosts','source','sourceRequest','sourceScratch','sourceNode','sourceAdmin'])||
    typeof c.host!=='string'||!/^([a-zA-Z0-9][a-zA-Z0-9.-]*|[a-fA-F0-9:]+)$/.test(c.host)||
    typeof c.user!=='string'||!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(c.user)||
    !Number.isInteger(c.port)||c.port<1||c.port>65535)fail('private_transport_configuration');
  for(const name of ['source','sourceRequest','sourceScratch','sourceNode','sourceAdmin','identityFile','knownHosts']){
    const value=c[name];
    if(typeof value!=='string'||!value.startsWith('/')||posix.resolve(value)!==value||/[\x00-\x1f\x7f]/.test(value))fail('private_transport_configuration');
  }
  // OpenSSH expands tokens, environment references and globs in these options.
  for(const p of [c.knownHosts,c.identityFile]){
    if(!/^\/[A-Za-z0-9_/. -]+$/.test(p))fail('private_transport_configuration');
    privateFile(p);
  }
  return c;
}
const quote=(arg:string)=>"'"+arg.replaceAll("'","'\\''")+"'";
const shell=(args:string[])=>args.map(quote).join(' ');

async function pullPrivateUnit(destination:string,transportFile:string){
  privateDirectory(destination);
  const c=transport(transportFile);
  const ssh=['-F','none','-T','-a','-x','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',
    '-o','GlobalKnownHostsFile=/dev/null','-o',`UserKnownHostsFile="${c.knownHosts}"`,
    '-o','UpdateHostKeys=no','-o','IdentitiesOnly=yes','-o','IdentityAgent=none',
    '-o','ClearAllForwardings=yes','-o','PreferredAuthentications=publickey',
    '-i',c.identityFile,'-p',String(c.port),'-l',c.user,'--',c.host];
  function remote(phase:string,command:string,input?:string,output?:number){
    const result=spawnSync('ssh',[...ssh,command],{input,encoding:'utf8',maxBuffer:256*1024,
      stdio:['pipe',output??'pipe','inherit']});
    if(result.error||result.status!==0){console.error('Private transfer interrupted during '+phase+'.');fail('private_transport_interrupted');}
    return result.stdout;
  }
  const admin=(...args:string[])=>parsePrivateConfiguration(remote(args[0],shell([c.sourceNode,c.sourceAdmin,...args])));
  const scratch=remote('source scratch creation',shell(['mktemp','-d',posix.join(c.sourceScratch,'memoir-pull.XXXXXXXX')])).trimEnd();
  if(posix.dirname(scratch)!==c.sourceScratch||!/^memoir-pull\.[A-Za-z0-9]+$/.test(posix.basename(scratch)))fail('private_transport_configuration');
  function send(name:string,value:unknown){
    const path=posix.join(scratch,name);
    remote('control message delivery','umask 077 && set -C && cat > '+quote(path),JSON.stringify(value));
    return path;
  }
  function prove(phase:'reserved'|'staged'){
    const ticket=admin('unit-private-challenge',c.source,c.sourceRequest,phase);
    return send(phase+'.json',answerPrivateChallenge(destination,ticket));
  }

  const pkg:UnitHandoverPackage=admin('unit-private-prepare',c.source,c.sourceRequest,prove('reserved'));
  const inventory=inspectPrivatePackage(destination,pkg);
  if(typeof pkg.directory!=='string'||posix.dirname(pkg.directory)!==posix.join(c.source,'handover')||
    !/^snapshot-[a-f0-9-]{36}$/.test(posix.basename(pkg.directory)))fail('handover_private_snapshot');
  const incoming=join(destination,'handover-in');
  let snapshot=join(incoming,'received');
  if(!existsSync(snapshot)){
    snapshot=mkdtempSync(join(incoming,'pull-'));
    for(const file of inventory.files){
      const target=join(snapshot,file.path);
      if(file.path.startsWith('durable/')&&!existsSync(dirname(target)))mkdirSync(dirname(target),{mode:0o700});
      const fd=openSync(target,'wx',0o600);
      try{remote('snapshot download',shell(['cat',posix.join(pkg.directory,file.path)]),undefined,fd);}finally{closeSync(fd);}
    }
  }
  stageUnitHandover(destination,{...pkg,directory:snapshot});
  const permit=admin('unit-private-confirm',c.source,c.sourceRequest,prove('staged'));
  const {memoir,operation}=pkg.signed.document;
  const activation=await activatePrivateHandover(destination,{memoir,operation,commitment:inventory.commitment,processesStopped:true},permit);
  const retired=admin('unit-retire',c.source,send('activation.json',activation.receipt));
  if(retired.state!=='retired'||retired.memoir!==memoir||retired.generation!==pkg.signed.document.predecessor.generation)fail('handover_source_retirement');
  return {memoir,operation,destination:activation.state,generation:activation.unit.generation,source:retired.state,commitment:inventory.commitment};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    const [destination,config,stopped,...extra]=process.argv.slice(2);
    if(!destination||!config||stopped!=='--processes-stopped'||extra.length)fail('usage');
    console.log(JSON.stringify(await pullPrivateUnit(destination,config)));
  }catch(error){
    console.error(JSON.stringify({error:(error as {code?:string}).code??'private_pull_failed',message:'Preserve both units and private transfer artifacts. Check the reported phase and host state before retrying the same reservation. Usage: node src/unit-private-pull.ts PRIVATE_DEST PRIVATE_SSH_CONFIG --processes-stopped'}));
    process.exitCode=1;
  }
}
