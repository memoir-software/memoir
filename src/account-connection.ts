/** Private account connection to a memoir server's `/v1/commands`. */
import {readFileSync} from 'node:fs';
import {commandsPath} from './command-url.ts';

export interface AccountConnection {endpoint:string;credential:string;}
export function loadAccountConnection(path:string):AccountConnection {
  try {
    const c=JSON.parse(readFileSync(path,'utf8'));
    if(typeof c.endpoint!=='string'||typeof c.credential!=='string'||!c.credential||c.database!==undefined)throw Error();
    const url=new URL(c.endpoint);
    if(url.username||url.password||url.search||url.hash||!commandsPath(url.href))throw Error();
    if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['127.0.0.1','[::1]'].includes(url.hostname)))throw Error();
    return {endpoint:url.href,credential:c.credential};
  }catch{throw Error('Cannot load the remote Memoir connection. Use an HTTPS endpoint or an HTTP loopback service, its /v1/commands path, and a private ordinary credential.');}
}
