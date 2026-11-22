/** Context IDs: labels for one AI context, issued by startup. Not credentials. */
import {randomBytes} from 'node:crypto';

const alphabet='abcdefghijklmnopqrstuvwxyz234567';
export const newContextId=()=>'c-'+[...randomBytes(6)].map(b=>alphabet[b&31]).join('');
const shape='c-[a-z2-7]{6}';
export const contextIdShape=new RegExp(`^${shape}$`);
/** Extract the startup header, including from probe output wrappers. */
export const contextIdFromText=(text:string)=>new RegExp(`Context ID: (${shape})\\. `).exec(text)?.[1];
