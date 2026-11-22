/** One processor's token access for shared-credentials.slow.test.ts. The
 * identity origin is the parent's fictional local endpoint; with `after-lock`
 * the child first waits until a peer holds the profile's auth.lock. */
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {accessToken,authLockLimits} from '../../src/chatgpt-auth.ts';
const [directory,endpoint,mode]=process.argv.slice(2),original=globalThis.fetch;
globalThis.fetch=(input,init)=>original(new URL(new URL(String(input)).pathname,endpoint),init);
if(mode==='bounded-wait')authLockLimits.waitMs=20;
if(mode==='after-lock'){
  while(!existsSync(join(directory,'auth.lock')))await new Promise(r=>setTimeout(r,20));
  console.log(JSON.stringify({lockSeen:true}));
}
console.log(JSON.stringify({token:await accessToken(directory)}));
