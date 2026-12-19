/** File-only preparation and inspection. Activation belongs to launchctl. */
import {mkdirSync,renameSync,rmdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {writeNew,syncDirectory} from './private-files.ts';
import {readPrivateConfiguration} from './private-configuration.ts';
import {roles,validateService,ownedServicePath as owned,exactService as exact,badService as bad,serviceTarget as target,serviceRoot as root,readServiceSpec,checkServiceDirectory,type Role,type ServiceConfig} from './local-service-config.ts';
export {roles,validateService,type Role,type ServiceConfig} from './local-service-config.ts';
export interface Lifecycle {state:'ready'|'running'|'held';reason:string;pid:number;}
export function loadService(directory:string,role:'status'|Role='status'){owned(directory,true);owned(join(directory,'service.json'));return validateService(readPrivateConfiguration(join(directory,'service.json')),role);}
export function label(config:ServiceConfig,role:Role){return `org.memoir.local.${createHash('sha256').update(target(config)).digest('hex').slice(0,16)}.${role}`;}
const xml=(v:string)=>v.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
export function renderPlist(config:ServiceConfig,directory:string,role:Role){
  const string=(v:string)=>`<string>${xml(v)}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>
<key>Label</key>${string(label(config,role))}
<key>ProgramArguments</key><array>${[config.node,...(role==='processor'?['--network-family-autoselection-attempt-timeout=2000']:[]),join(config.release,'src/macos-service-run.ts'),directory,role].map(string).join('')}</array>
<key>WorkingDirectory</key>${string(config.release)}
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ThrottleInterval</key><integer>10</integer>
<key>ExitTimeOut</key><integer>120</integer>
<key>AbandonProcessGroup</key><false/>
<key>Umask</key><integer>63</integer>
<key>StandardOutPath</key>${string(join(directory,`${role}.out.log`))}
<key>StandardErrorPath</key>${string(join(directory,`${role}.err.log`))}
</dict></plist>\n`;
}
export function lifecycle(directory:string,role:Role):Lifecycle {
  owned(directory,true);const path=join(directory,`${role}.json`);owned(path);const value=readPrivateConfiguration(path);
  exact(value,['state','reason','pid']);
  if(!['ready','running','held'].includes(value.state)||typeof value.reason!=='string'||!/^[a-z0-9_]{1,64}$/.test(value.reason)||!Number.isSafeInteger(value.pid)||value.pid<0)bad();
  return value;
}
export function saveLifecycle(directory:string,role:Role,value:Lifecycle){
  const path=join(directory,`${role}.json`),temp=path+`.${process.pid}.tmp`;
  writeNew(temp,value);renameSync(temp,path);syncDirectory(directory);
}
export function prepareService(input:string,directory:string){
  const config=readServiceSpec(input);checkServiceDirectory(config,directory);
  mkdirSync(directory,{mode:0o700}); // Never replace another installation or its holds.
  writeNew(join(directory,'service.json'),config);
  for(const role of roles){
    writeNew(join(directory,`${role}.json`),{state:'ready',reason:'prepared',pid:0});
    for(const stream of ['out','err'])writeFileSync(join(directory,`${role}.${stream}.log`),'',{flag:'wx',mode:0o600});
    writeFileSync(join(directory,`${label(config,role)}.plist`),renderPlist(config,directory,role),{flag:'wx',mode:0o600});
  }
  syncDirectory(directory);return {directory,labels:roles.map(role=>label(config,role)),release:root};
}
export function rearmService(directory:string,role:Role){
  // Caller must first disable/bootout the job. PID check adds protection against
  // accidental rearming of a live runner; it is not cross-host fencing.
  const prior=lifecycle(directory,role);
  if(prior.pid){try{process.kill(prior.pid,0);throw Error('service_still_running');}catch(error){if((error as NodeJS.ErrnoException).code!=='ESRCH')throw error;}}
  saveLifecycle(directory,role,{state:'ready',reason:'reviewed',pid:0});
  try{rmdirSync(join(directory,`${role}.lock`));}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}return {role,prior,rearmed:true};
}
export function serviceCommand(args:string[]){
  const [action,path,role,...flags]=args;
  if(action==='prepare'&&args.length===3)return prepareService(path,role);
  if(action==='status'&&args.length===2){const config=loadService(path);return {release:config.release,labels:roles.map(r=>({label:label(config,r),...lifecycle(path,r)})),note:'Lifecycle only; launchctl print establishes whether each job is loaded/running.'};}
  if(action==='rearm'&&roles.includes(role as Role)&&flags.join(' ')==='--jobs-stopped --cause-reviewed')return rearmService(path,role as Role);
  throw Error('Usage: macos-service.ts prepare SPEC.json NEW_PRIVATE_DIR | status SERVICE_DIR | rearm SERVICE_DIR reader|processor --jobs-stopped --cause-reviewed');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{if(process.platform!=='darwin')throw Error('macOS required');console.log(JSON.stringify(serviceCommand(process.argv.slice(2)),null,2));}
  catch{console.error('Memoir service preparation/control refused. Check private paths, configuration, stopped jobs and docs/macos-service.md. Existing evidence is retained.');process.exitCode=1;}
}
