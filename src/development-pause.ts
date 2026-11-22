/** Administrator update maintenance. Error handling belongs to availability.ts.
 * The existing private file name is retained for installed deploy tooling. */
import {readFileSync,statSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fail,type Store} from './store.ts';

export const DEVELOPMENT_PAUSE_FILE='development-pause.json';
interface PauseFile {updating:boolean;}
const cache=new Map<string,{mtimeMs:number}&PauseFile>();
function pauseFile(instance:string|null|undefined):PauseFile|undefined {
  if(!instance)return undefined;
  const file=join(instance,DEVELOPMENT_PAUSE_FILE);let mtimeMs:number;
  try{mtimeMs=statSync(file).mtimeMs;}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT'){cache.delete(file);return undefined;}throw error;}
  const known=cache.get(file);if(known?.mtimeMs===mtimeMs)return known;
  // An older file's ownerName is accepted and ignored: no outside text names a person.
  let object=false,updating=false;
  try{
    const v=JSON.parse(readFileSync(file,'utf8'));
    object=typeof v==='object'&&v!==null&&!Array.isArray(v);updating=object&&v.updating===true;
  }catch{}
  if(!object)fail('development_pause_config',`${file} must be a JSON object, such as {}.`);
  const parsed={updating};cache.set(file,{mtimeMs,...parsed});return parsed;
}
const instanceOf=(store:Store)=>{const location=store.db.location();return location?dirname(location):null;};

export const updatingMessage='Memoir is being updated by its server owner and answers no calls until the update ends, usually within the hour. Nothing was done. '+
  'Wait, then repeat this call later. If your person is waiting on Memoir, tell them it is being updated.';
/** The update pause's notice while the administrator has set `"updating": true`, otherwise null. */
export function updatingNotice(store:Store):string|null {
  return pauseFile(instanceOf(store))?.updating?updatingMessage:null;
}
