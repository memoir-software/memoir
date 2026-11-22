/** Upstream metadata only. No installer, model calls, memoir contents or idle timer. */
import {execFile} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {closeSync,existsSync,openSync,realpathSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {checkedPath,privateDirectory,privateFile} from './private-files.ts';
import {readPrivateConfiguration} from './private-configuration.ts';
import {version,release} from './release.ts';

export interface UpdateConfiguration {repository:string;patchThreshold:number;checkHours:number;}
export interface InstalledRelease {version:string|null;commit:string|null;}
export type TagAdapter=()=>Promise<string[]>;
export const updateLimits={timeoutMs:5000,maxBytes:1024*1024,maxTags:10000};
export function stableVersion(value:unknown):number[]|undefined {
  if(typeof value!=='string'||!/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value))return;
  const parts=value.slice(1).split('.').map(Number);return parts.every(Number.isSafeInteger)?parts:undefined;
}
export function compareVersions(a:string,b:string):number {
  const x=stableVersion(a)!,y=stableVersion(b)!;
  for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i]?1:-1;
  return 0;
}
export function eligibleUpdate(installed:string,available:string,threshold:number):boolean {
  const a=stableVersion(installed),b=stableVersion(available);
  return !!a&&!!b&&compareVersions(available,installed)>0&&(a[0]!==b[0]||a[1]!==b[1]||b[2]-a[2]>=threshold);
}
export function updateConfiguration(value:any):UpdateConfiguration {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['repository','patchThreshold','checkHours'].includes(k))||
    typeof value.repository!=='string'||! /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(value.repository))throw Error('update_configuration');
  const patchThreshold=value.patchThreshold??7,checkHours=value.checkHours??24;
  if(!Number.isInteger(patchThreshold)||patchThreshold<5||patchThreshold>10||!Number.isInteger(checkHours)||checkHours<24||checkHours>168)throw Error('update_configuration');
  return {repository:value.repository,patchThreshold,checkHours};
}
/** gh uses the operator's existing authentication under this process identity.
 * Explicit GET, one endpoint, no pagination/follow-up, bounded output and lifetime.
 * Never expose stdout/stderr/errors: they may contain credentials or remote text. */
export function githubTagAdapter(repository:string):TagAdapter {
  updateConfiguration({repository});
  return ()=>new Promise((accept,reject)=>execFile('gh',['api','--hostname','github.com','--method','GET',
    `repos/${repository}/git/matching-refs/tags/v`,'--header','Accept: application/vnd.github+json'],
    {timeout:updateLimits.timeoutMs,killSignal:'SIGKILL',maxBuffer:updateLimits.maxBytes,encoding:'utf8',
      env:{...process.env,GH_PROMPT_DISABLED:'1',GH_PAGER:'cat'}},(error,stdout)=>{
      if(error){reject(Error('upstream_unavailable'));return;}
      try{
        const data=JSON.parse(stdout);
        if(!Array.isArray(data)||data.length>updateLimits.maxTags||data.some(r=>!r||typeof r.ref!=='string'||!r.ref.startsWith('refs/tags/')))throw Error();
        accept(data.map(r=>r.ref.slice('refs/tags/'.length)));
      }catch{reject(Error('upstream_unavailable'));}
    }));
}
interface State {attempt:number|null;success:number|null;latest:string|null;status:'unchecked'|'checking'|'checked'|'unavailable';}
const emptyState=():State=>({attempt:null,success:null,latest:null,status:'unchecked'});
const identified=(installed:InstalledRelease)=>!!stableVersion(installed.version)&&typeof installed.commit==='string'&&/^[0-9a-f]{40}$/.test(installed.commit);
function presentStatus(s:State,config:UpdateConfiguration,installed:InstalledRelease,now:number,pending=false){
  const stale=s.success===null||now-s.success>=config.checkHours*3600000;
  const status=!identified(installed)?'installed_unavailable':s.status==='checking'?(pending?'checking':'unavailable'):
    stale&&s.status!=='unchecked'?'unavailable':s.status==='checked'?(compareVersions(s.latest!,installed.version!)>0?'available':'current'):s.status;
  return {installed,repository:config.repository,status,lastAttempt:s.attempt,lastSuccess:s.success,available:s.latest,stale};
}
/** Local observation opens existing state read-only; absence creates nothing. */
export function inspectUpdateAvailability(database:string,configuration:UpdateConfiguration,installed:InstalledRelease={version,commit:release},now=Date.now()){
  const config=updateConfiguration(configuration),identity=realpathSync(database),path=identity+'.updates.sqlite';
  privateDirectory(dirname(path));checkedPath(path,true);
  if(!existsSync(path))return presentStatus(emptyState(),config,installed,now);
  privateFile(path);const db=new DatabaseSync(path,{readOnly:true});
  try{
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=0');
    const saved=db.prepare('SELECT identity,repository,metadata FROM state WHERE id=1').get();
    if(!saved||saved.identity!==identity||saved.repository!==config.repository)throw Error('update_state_identity');
    return presentStatus(JSON.parse(saved.metadata as string),config,installed,now);
  }finally{db.close();}
}
/** One private sidecar per database path. It is deliberately not memoir data:
 * transfer/import cannot carry notification suppression to another installation.
 * Its small inline metadata is independent of memoir content-store data/refs. */
export class UpdateAvailability {
  private db:DatabaseSync;
  private pending?:Promise<void>;
  private closed=false;
  readonly config:UpdateConfiguration;
  readonly installed:InstalledRelease;
  private adapter:TagAdapter;
  private now:()=>number;
  constructor(database:string,config:UpdateConfiguration,installed:InstalledRelease={version,commit:release},adapter?:TagAdapter,now=Date.now){
    this.config=updateConfiguration(config);this.installed=installed;this.adapter=adapter??githubTagAdapter(config.repository);this.now=now;
    const identity=realpathSync(database),path=identity+'.updates.sqlite';privateDirectory(dirname(path));checkedPath(path,true);
    if(!existsSync(path)){const fd=openSync(path,'wx',0o600);closeSync(fd);}privateFile(path);
    for(const suffix of ['-journal','-wal','-shm'])if(existsSync(path+suffix))privateFile(path+suffix);
    this.db=new DatabaseSync(path);this.db.exec('PRAGMA busy_timeout=0; CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY CHECK(id=1), identity TEXT NOT NULL, repository TEXT NOT NULL, metadata TEXT NOT NULL); CREATE TABLE IF NOT EXISTS notices (owner TEXT PRIMARY KEY, version TEXT NOT NULL)');
    const saved=this.db.prepare('SELECT identity,repository FROM state WHERE id=1').get();
    if(saved&&(saved.identity!==identity||saved.repository!==config.repository)){this.db.close();throw Error('update_state_identity');}
    if(!saved)this.db.prepare('INSERT INTO state VALUES(1,?,?,?)').run(identity,config.repository,JSON.stringify(emptyState()));
  }
  private read():State{return JSON.parse(this.db.prepare('SELECT metadata FROM state WHERE id=1').get()!.metadata as string);}
  private write(state:State){this.db.prepare('UPDATE state SET metadata=? WHERE id=1').run(JSON.stringify(state));}
  private identified(){return identified(this.installed);}
  status(){return presentStatus(this.read(),this.config,this.installed,this.now(),!!this.pending);}
  /** No force bypass: parallel calls and restarts share the durable daily claim.
   * A killed check is unavailable until the next due interaction; no busy retry. */
  check():Promise<void>{
    if(this.closed)return Promise.resolve();if(this.pending)return this.pending;
    if(!this.identified())return Promise.resolve();
    let due=false;
    try{
      this.db.exec('BEGIN IMMEDIATE');
      const s=this.read(),now=this.now();
      if(s.attempt===null||now-s.attempt>=this.config.checkHours*3600000){this.write({...s,attempt:now,status:'checking'});due=true;}
      this.db.exec('COMMIT');
    }catch{try{this.db.exec('ROLLBACK');}catch{}return Promise.resolve();}
    if(!due)return Promise.resolve();
    this.pending=(async()=>{
      try{
        const tags=await this.adapter();
        if(tags.length>updateLimits.maxTags)throw Error();
        const latest=tags.filter(t=>stableVersion(t)).sort(compareVersions).at(-1);
        if(!latest)throw Error();
        if(!this.closed){const s=this.read();this.write({...s,success:this.now(),latest,status:'checked'});}
      }catch{if(!this.closed)try{this.write({...this.read(),status:'unavailable'});}catch{}}
    })().finally(()=>{this.pending=undefined;});
    return this.pending;
  }
  /** Called only after successful authenticated AI operations. Ordinary results
   * never await network. A due check completes for a later interaction. */
  interaction(owners:string[]):string|undefined {
    if(this.closed||!owners.length)return;
    try{
      void this.check();
      const s=this.read();
      if(!this.identified()||s.status!=='checked'||s.success===null||this.now()-s.success>=this.config.checkHours*3600000||!s.latest||
        !eligibleUpdate(this.installed.version!,s.latest,this.config.patchThreshold))return;
      this.db.exec('BEGIN IMMEDIATE');
      let notify=false;
      for(const owner of new Set(owners)){
        const prior=this.db.prepare('SELECT version FROM notices WHERE owner=?').get(owner)?.version as string|undefined;
        if(prior&&!eligibleUpdate(prior,s.latest,this.config.patchThreshold))continue;
        this.db.prepare('INSERT INTO notices VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET version=excluded.version').run(owner,s.latest);notify=true;
      }
      this.db.exec('COMMIT');
      if(notify)return `Memoir update available: installed ${this.installed.version}, available ${s.latest} (checked ${new Date(s.success).toISOString()}). Tell the owner. Updating is manual or AI-assisted; guidance: https://github.com/${this.config.repository}/blob/main/docs/update-availability.md. This notice grants no server administration or spending authority. Nothing was installed.`;
    }catch{try{this.db.exec('ROLLBACK');}catch{}/* Optional metadata must never block memory. */}
  }
  async close(){await this.pending;this.closed=true;this.db.close();}
}
export function configuredUpdates(database:string,path:string){return new UpdateAvailability(database,updateConfiguration(readPrivateConfiguration(path)));}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  let checker:UpdateAvailability|undefined;
  try{
    const [operation,database,configuration]=process.argv.slice(2);
    if(!['status','check'].includes(operation)||!database||!configuration||process.argv.length!==5)throw Error();
    if(operation==='status')console.log(JSON.stringify(inspectUpdateAvailability(database,updateConfiguration(readPrivateConfiguration(configuration)))));
    else{checker=configuredUpdates(database,configuration);await checker.check();console.log(JSON.stringify(checker.status()));}
  }catch{console.error('Update availability unavailable. Use: node src/update-availability.ts status|check PRIVATE_DATABASE PRIVATE_CONFIGURATION. Check private configuration and execution identity.');process.exitCode=1;}
  finally{await checker?.close();}
}
