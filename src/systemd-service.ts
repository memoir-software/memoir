/** Prepare inert system-service files. Registration and activation stay with the administrator. */
import {mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {writeNew,syncDirectory} from './private-files.ts';
import {roles,readServiceSpec,checkServiceDirectory,serviceArguments,serviceFileEnvironment,serviceEnvironmentNames,type Role,type ServiceConfig} from './local-service-config.ts';

export type UnitServiceConfig=ServiceConfig&{unit:string;hostState:string;instance?:never};
const bad=()=>{throw Error('systemd_service_configuration');};
// This is the existing Linux operator profile's literal path subset, not shell quoting.
function literal(value:string){if(!/^\/[A-Za-z0-9_./-]+$/.test(value))bad();return value;}
export function systemdName(config:UnitServiceConfig,role:Role){
  return `memoir-${createHash('sha256').update(config.unit).digest('hex').slice(0,16)}-${role}.service`;
}
export function renderSystemd(config:UnitServiceConfig,role:Role,identity:{uid:number;gid:number}){
  if(!roles.includes(role)||![identity.uid,identity.gid].every(id=>Number.isSafeInteger(id)&&id>0))bad();
  if(!config.unit||config.instance!==undefined||!config.hostState)bad();
  const argv=[config.node,...serviceArguments(config,role)];
  literal(config.release);for(const argument of argv)if(argument.startsWith('/'))literal(argument);
  const environment=serviceFileEnvironment(config,role);
  for(const value of Object.values(environment))literal(value!);
  const unset=Object.values(serviceEnvironmentNames).filter(name=>!Object.hasOwn(environment,name));
  return `[Unit]\nDescription=Memoir unit ${role}\nAfter=network-online.target\nStartLimitIntervalSec=600\nStartLimitBurst=5\n
[Service]\nType=simple\nUser=${identity.uid}\nGroup=${identity.gid}\nWorkingDirectory=${config.release}\nExecStart=${argv.join(' ')}\n${Object.entries(environment).map(([name,value])=>`Environment=${name}=${value}\n`).join('')}UnsetEnvironment=${unset.join(' ')}\nRestart=always\nRestartSec=10\n${role==='processor'?'RestartPreventExitStatus=20\n':''}KillSignal=SIGTERM\nTimeoutStopSec=infinity\nSendSIGKILL=no\nUMask=0077\nStandardOutput=journal\nStandardError=journal\n
[Install]\nWantedBy=multi-user.target\n`;
}
export function prepareSystemdService(input:string,directory:string){
  const config=readServiceSpec(input);
  if(config.unit===undefined||config.instance!==undefined)bad();
  checkServiceDirectory(config,directory);literal(directory);
  // Run as the already selected service identity, never infer one or prepare root jobs.
  const identity={uid:process.getuid?.()??0,gid:process.getgid?.()??0};
  const selected=config as UnitServiceConfig;
  // Validate and render every file before publishing even the output directory.
  const files=roles.map(role=>({name:systemdName(selected,role),text:renderSystemd(selected,role,identity)}));
  mkdirSync(directory,{mode:0o700});
  writeNew(join(directory,'service.json'),{format:'memoir-systemd-files-1',...identity,config,files:files.map(file=>file.name)});
  for(const file of files)writeFileSync(join(directory,file.name),file.text,{flag:'wx',mode:0o600});
  syncDirectory(directory);
  return {directory,files:files.map(file=>file.name),release:config.release,...identity,note:'Files only; native admission and systemd loaded state remain unverified.'};
}
export function systemdCommand(args:string[]){
  if(args.length!==3||args[0]!=='prepare')throw Error('Usage: node src/systemd-service.ts prepare PRIVATE_SPEC.json NEW_PRIVATE_DIRECTORY');
  return prepareSystemdService(args[1],args[2]);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{if(process.platform!=='linux')throw Error('Linux required');console.log(JSON.stringify(systemdCommand(process.argv.slice(2)),null,2));}
  catch{console.error('Memoir systemd preparation refused. Check private paths, the non-root service identity and docs/systemd-service.md. Existing evidence is retained.');process.exitCode=1;}
}
