import { lstatSync } from 'node:fs';
import { join,resolve,relative,isAbsolute,sep } from 'node:path';
import type { Models } from '@earendil-works/pi-ai';
import { apiKeyConnection } from './api-key-connection.ts';
import { chatgptSubscriptionConnection } from './chatgpt-connection.ts';
import { configureConnections,type ConnectionFactory } from './inference.ts';
import { apiKeyFileName,type RuntimeConfig } from './runtime-config.ts';
import { readPrivateConfiguration } from './private-configuration.ts';
import { stateContainerDirectory } from './private-files.ts';
import { fail } from './store.ts';

function readApiKey(root:string,name:string):string {
  try{
    const path=join(stateContainerDirectory(root),name);
    if(lstatSync(path).uid!==process.getuid?.())fail('credential_unavailable');
    const value=readPrivateConfiguration(path);
    if(Object.keys(value).length!==1||!Object.hasOwn(value,'apiKey')||
       typeof value.apiKey!=='string'||!/^[!-~]{1,4096}$/.test(value.apiKey))fail('credential_unavailable');
    return value.apiKey;
  }catch{fail('credential_unavailable');}
}

/** Host composition, outside the task engine. A subscription reference names a
 * directory beneath privateStateRoot. An API-key reference is env:VARIABLE or
 * file:NAME under the same root; each route uses only its selected source.
 * Other hosts can supply their own factories and secret storage to the router.
 */
export function localConnections(config:RuntimeConfig,privateStateRoot:string,models:Models,environment:NodeJS.ProcessEnv=process.env) {
  const factories=new Map<string,ConnectionFactory>([
    ['chatgpt-subscription',profile=>{
      if(profile.provider!=='openai')fail('subscription_provider');
      const directory=resolve(privateStateRoot,profile.credentialRef);
      const path=relative(resolve(privateStateRoot),directory);
      if(!path||path.split(sep)[0]==='..'||isAbsolute(path))fail('private_state_reference');
      return chatgptSubscriptionConnection(directory);
    }],
    ['api-key',profile=>{
      const file=apiKeyFileName(profile.credentialRef);
      if(file)return apiKeyConnection(models,profile.provider,async()=>readApiKey(privateStateRoot,file));
      const match=/^env:([A-Za-z_][A-Za-z0-9_]*)$/.exec(profile.credentialRef);
      if(!match)fail('credential_reference');
      return apiKeyConnection(models,profile.provider,async()=>{
        const key=environment[match[1]];if(!key?.trim())fail('credential_unavailable');return key;
      });
    }]
  ]);
  return configureConnections(config,factories);
}
