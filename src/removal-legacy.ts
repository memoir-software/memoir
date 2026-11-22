/** Bounded transition input for obsolete released client packages, never a loader. */
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import {privateDirectory,privateFile} from './private-files.ts';
import {readPrivateConfiguration} from './private-configuration.ts';
import {fields} from './removal-shapes.ts';
import {digest,fail,type Store} from './store.ts';

const format='memoir-legacy-retirement-1';
const personal=['memoirs.json','personal-connection.json'];
const mixed=[...personal,'shared-connection.json'];
const markers=['trial-started.json','trial-complete.json'];
const people=['first','second'] as const;
type Hashes=Record<string,string>;
export interface LegacyRetirement {
  format:typeof format;root:string;obsoleteCopies:true;
  packages:{label:string;files:Hashes}[];trial?:Hashes;
}
function bad():never {return fail('removal_legacy_declaration','Use an exact declaration of verified obsolete source packages; preserve unknown or changed files.');}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function hashes(value:any,names:string[]):Hashes {
  if(!fields(value,names)||!Object.values(value).every(h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h)))bad();
  return Object.fromEntries(names.slice().sort().map(n=>[n,value[n]]));
}
/** Pure validation also works after commit, when credentials and files are gone. */
export function parseLegacyRetirement(value:any):LegacyRetirement {
  if(!fields(value,['format','root','obsoleteCopies','packages'],['trial'])||value.format!==format||value.obsoleteCopies!==true||
    typeof value.root!=='string'||!value.root.startsWith('/')||resolve(value.root)!==value.root||
    !Array.isArray(value.packages)||!value.packages.length)bad();
  const packages=value.packages.map((p:any)=>{
    if(!fields(p,['label','files'])||typeof p.label!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(p.label))bad();
    return {label:p.label as string,files:hashes(p.files,Object.hasOwn(p.files??{},'shared-connection.json')?mixed:personal)};
  }).sort((a:{label:string},b:{label:string})=>a.label.localeCompare(b.label));
  if(new Set(packages.map((p:{label:string})=>p.label)).size!==packages.length)bad();
  return {format,root:value.root,obsoleteCopies:true,packages,...(Object.hasOwn(value,'trial')?{trial:hashes(value.trial,markers)}:{})};
}
export function readLegacyRetirement(path:string,root:string){
  privateFile(path);
  const within=relative(resolve(root),resolve(path));
  if(!within||within!=='..'&&!within.startsWith('../'))bad();
  return parseLegacyRetirement(readPrivateConfiguration(path));
}
function checkedFile(path:string,expected:string){
  privateFile(path);
  // Declaration checks standard SHA-256 of exact bytes; FileActions keep their
  // existing base64 digest contract independently.
  if(createHash('sha256').update(readFileSync(path)).digest('hex')!==expected)fail('removal_legacy_changed');
  return readPrivateConfiguration(path);
}
/** The loopback account address that released client packages recorded.
 * Servers no longer answer it (#1212); it only identifies obsolete copies. */
function checkEndpoint(endpoint:unknown){
  let url:URL;try{url=new URL(endpoint as string);}catch{fail('trial_endpoint');}
  if(typeof endpoint!=='string'||url!.protocol!=='http:'||!['127.0.0.1','[::1]'].includes(url!.hostname)||url!.pathname!=='/v1/memory'||
    url!.username||url!.password||url!.search||url!.hash)fail('trial_endpoint');
  return endpoint as string;
}
function connection(path:string,expected:string,store:Store){
  const c=checkedFile(path,expected);
  if(!fields(c,['endpoint','credential'])||typeof c.credential!=='string'||!c.credential)bad();
  checkEndpoint(c.endpoint);
  const secret=store.get(digest(c.credential)),account=secret&&store.get(secret.data.account),memoir=secret&&store.get(secret.memoir);
  if(secret?.kind!=='credential'||!['active','revoked'].includes(secret.state)||account?.kind!=='account'||account.memoir!==secret.memoir||memoir?.kind!=='memoir'||memoir.data.kind!=='ordinary')bad();
  return {endpoint:c.endpoint as string,account:account.id,memoir:secret.memoir};
}
type Package=ReturnType<typeof inspectPackage>;
function inspectPackage(root:string,p:LegacyRetirement['packages'][number],store:Store){
  const dir=privateDirectory(join(root,'clients',p.label));
  if(!same(readdirSync(dir).sort(),Object.keys(p.files).sort()))fail('removal_legacy_changed');
  const combined=checkedFile(join(dir,'memoirs.json'),p.files['memoirs.json']),isMixed=Object.hasOwn(p.files,'shared-connection.json');
  if(!fields(combined,['connections','startup'],isMixed?['goalOwner']:[])||
    !fields(combined.connections,isMixed?['personal','shared']:['personal'])||
    combined.connections.personal!=='personal-connection.json'||isMixed&&combined.connections.shared!=='shared-connection.json'||
    !same(combined.startup,isMixed?['personal','shared']:['personal'])||
    Object.hasOwn(combined,'goalOwner')&&combined.goalOwner!=='personal')bad();
  const own=connection(join(dir,'personal-connection.json'),p.files['personal-connection.json'],store);
  if(store.get(own.account)?.data.owner!==true)bad();
  const shared=isMixed?connection(join(dir,'shared-connection.json'),p.files['shared-connection.json'],store):undefined;
  if(shared&&(shared.endpoint!==own.endpoint||shared.memoir===own.memoir))bad();
  return {dir,personal:own,shared};
}
function completedTrial(root:string,declaration:LegacyRetirement,packages:Map<string,Package>,store:Store){
  const started=checkedFile(join(root,markers[0]),declaration.trial![markers[0]]),done=checkedFile(join(root,markers[1]),declaration.trial![markers[1]]);
  if(!fields(started,['format','state','config'])||started.format!=='memoir-two-person-trial-1'||started.state!=='started'||
    !fields(done,['format','state','directory','shared','people','processing'])||done.format!==started.format||done.state!=='complete'||done.directory!==root||
    done.processing!=='Not started. Zero funds; no provider, search disclosure, seed content or SSH setup added.'||
    !fields(done.shared,['memoir','index','owners'])||!fields(done.people,[...people]))bad();
  const config=started.config;
  const name=(v:any)=>typeof v==='string'&&v.trim().length>0&&v.length<=200;
  if(!fields(config,['shared','people'])||!fields(config.shared,['name','owners'])||!name(config.shared.name)||
    !Array.isArray(config.shared.owners)||config.shared.owners.length!==1||!people.includes(config.shared.owners[0])||
    !same(config.shared.owners,done.shared.owners)||!fields(config.people,[...people]))bad();
  const shared=store.get(done.shared.memoir);
  if(shared?.kind!=='memoir'||shared.data.kind!=='ordinary'||shared.data.index!==done.shared.index)bad();
  const personals=new Set<string>(),sharedAccounts=new Set<string>();
  for(const person of people){
    const p=done.people[person],c=config.people[person],pkg=packages.get(person);
    if(!fields(c,['accountName','personalMemoir','endpoint','personalReadsShared'])||!name(c.accountName)||!name(c.personalMemoir)||typeof c.personalReadsShared!=='boolean'||
      !fields(p,['directory','personal','sharedAccount','sharedOwner'])||p.directory!==join(root,'clients',person)||
      !fields(p.personal,['memoir','manager','guidance','index','account','owner','readsShared'],['writing'])||p.personal.owner!==true||
      p.personal.readsShared!==c.personalReadsShared||p.sharedOwner!==config.shared.owners.includes(person)||
      !pkg?.shared||pkg.personal.endpoint!==c.endpoint||pkg.personal.memoir!==p.personal.memoir||pkg.personal.account!==p.personal.account||
      pkg.shared.memoir!==done.shared.memoir||pkg.shared.account!==p.sharedAccount)bad();
    checkEndpoint(c.endpoint);
    const m=store.get(p.personal.memoir)!;
    for(const key of ['manager','guidance','index',...(Object.hasOwn(p.personal,'writing')?['writing']:[])])if(m.data[key]!==p.personal[key])bad();
    personals.add(p.personal.memoir);sharedAccounts.add(p.sharedAccount);
  }
  if(personals.size!==2||sharedAccounts.size!==2)bad();
}
/** Validate before erasure only. Returns fixed contained paths, never secrets. */
export function inventoryLegacyRetirement(root:string,store:Store,input:LegacyRetirement){
  const declaration=parseLegacyRetirement(input);
  if(declaration.root!==root)bad();
  privateDirectory(join(root,'clients'));
  const packages=new Map(declaration.packages.map(p=>[p.label,inspectPackage(root,p,store)]));
  if(declaration.trial)completedTrial(root,declaration,packages,store);
  else if(markers.some(n=>existsSync(join(root,n)))&&people.some(p=>packages.has(p))) {
    // Never strand the other half of an old trial or clear an incomplete start.
    fail('removal_legacy_trial_required','Retire a completed trial pair with both associated packages in the same plan.');
  }
  return {labels:new Set(packages.keys()),files:[...declaration.packages.flatMap(p=>Object.keys(p.files).map(n=>join(root,'clients',p.label,n))),
    ...(declaration.trial?markers.map(n=>join(root,n)):[])],directories:[...packages.values()].map(p=>p.dir)};
}
