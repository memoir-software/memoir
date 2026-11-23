/** Deployed version and commit. The deploy command writes `RELEASE` into the
 * release's batch directory (`next/` in every release, D-561) as
 * `VERSION COMMIT` (for example `v0.1.1 1503316…`); releases deployed before
 * versions hold only the commit and report its short hash as the version. A
 * development checkout has no RELEASE and reports null for both. */
import {readFileSync} from 'node:fs';
export function isReleaseCommit(value:unknown):value is string {
  return typeof value==='string'&&value.length===40&&/^[0-9a-f]{40}$/.test(value);
}
export function parseRelease(text:string):{version:string;commit:string}|null{
  const words=text.trim().split(/\s+/),commit=words.at(-1)??'';
  if(!isReleaseCommit(commit))return null;
  if(words.length===1)return {version:commit.slice(0,7),commit};
  return words.length===2&&/^v\d+(\.\d+)*$/.test(words[0])?{version:words[0],commit}:null;
}
const parsed=(()=>{try{return parseRelease(readFileSync(new URL('../RELEASE',import.meta.url),'utf8'));}catch{return null;}})();
/** Deployed commit; compare releases by this, never by version. */
export const release=parsed?.commit??null;
export const version=parsed?.version??null;
/** MCP `serverInfo` for initialize: the deployed version, or `development`
 * from a checkout. */
export const serverInfo={name:'memoir',version:version??'development'};
