/** Private experimental CLI; never registered as an ordinary or worker tool. */
import {pathToFileURL} from 'node:url';
import {readPrivateConfiguration} from './private-configuration.ts';
import {captureInstallation,inspectInstallationCapture,restoreInstallationQuarantine} from './installation-capture.ts';

const usage=`Experimental named-root capture (memoir-fictional-installation-capture-1):
  node src/installation-capture-cli.ts capture ROOTS.json NEW_DESTINATION --processes-stopped
  node src/installation-capture-cli.ts inspect CAPTURE
  node src/installation-capture-cli.ts quarantine CAPTURE NEW_DESTINATION
ROOTS.json is a private JSON object mapping names to absolute directory paths.
Capture requires already stopped processes; this command stops nothing.
Complete means only the named roots. Quarantine is inert, never activation or rollback.
See docs/installation-capture.md for scope and retained partial failures.
`;
const bad=(code:string):never=>{throw Error(code);};
function summary(command:string,result:ReturnType<typeof inspectInstallationCapture>){
 return {command,format:result.manifest.format,state:command==='quarantine'?'quarantined-unactivated':command==='capture'?'captured':'inspected',
  checksum:result.checksum,roots:Object.keys(result.manifest.roots).length,files:result.manifest.files.length,
  sqliteSnapshots:result.manifest.files.filter(file=>file.sqlite).length,
  captureComplete:result.captureComplete,artifactMappingComplete:result.artifactMappingComplete,conversionReady:result.conversionReady,
  originalPathsRecreated:false,servicesStarted:false,placementAuthorityVerified:false};
}
export function installationCaptureCommand(args:string[]){
 const [command,source,destination,assertion]=args;
 if(args.length===1&&command==='--help')return usage;
 if(command==='capture'){
  if(args.length===3)bad('capture_source_stop_required');
  if(args.length!==4||assertion!=='--processes-stopped'||!source||!destination)bad('capture_cli_arguments');
  let roots:unknown;
  try{roots=readPrivateConfiguration(source);}catch{bad('capture_roots_file');}
  if(!roots||typeof roots!=='object'||Array.isArray(roots)||Object.values(roots).some(value=>typeof value!=='string'))bad('capture_roots');
  return summary(command,captureInstallation(roots as Record<string,string>,destination,{sourceStopped:true}));
 }
 if(command==='inspect'&&args.length===2&&source)return summary(command,inspectInstallationCapture(source));
 if(command==='quarantine'&&args.length===3&&source&&destination)return summary(command,restoreInstallationQuarantine(source,destination));
 return bad('capture_cli_arguments');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const result=installationCaptureCommand(process.argv.slice(2));process.stdout.write(typeof result==='string'?result:JSON.stringify(result)+'\n');}
 catch(error){
  // Filesystem/SQLite/parser diagnostics can contain private paths or contents.
  const e=error as {code?:unknown;message?:unknown},code=typeof e.code==='string'?e.code:e.message;
  const safe=typeof code==='string'&&/^(capture_[a-z_]+|private_(file|directory)_required|symlink_refused|EEXIST|ENOENT|EACCES)$/.test(code)?code:'capture_failed';
  process.stderr.write(JSON.stringify({error:safe,complete:false,partialOutputMayRemain:true})+'\n');process.exitCode=1;
 }
}
