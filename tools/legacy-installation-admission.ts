/** Fictional acceptance diagnostic only. Capture and inspect; never install,
 * activate, send pending input, or confer authority on copied host/client files. */
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readFileSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureInstallation,inspectInstallationCapture,installationInventory,restoreInstallationQuarantine,type CaptureRoots} from './installation-capture.ts';
import {inspectLegacyConversion,verifyLegacyConversionManifest} from '../src/legacy-conversion.ts';
import {prepareLegacyUnitConversion,closeLegacyUnitConversion,legacyConversionDescription} from '../src/legacy-unit-input.ts';
import {createLegacyHostCustody,legacyHostCustodyDisposition,type LegacyHostCustodyRequest} from '../src/legacy-host-custody.ts';
import {loadSystem,type SystemPage} from '../src/system.ts';
import {checkedPath,privateDirectory,writeNew,syncDirectory} from '../src/private-files.ts';
import {readPrivateConfiguration} from '../src/private-configuration.ts';

interface Selection {root:string;path:string;}
export interface FictionalAdmissionRequest {
  /** Named roots are an explicit fixture boundary, not discovery or permission. */
  roots:CaptureRoots;backend:Selection;mapping:unknown;
}
interface Options {sourceStopped:boolean;systemPages?:SystemPage[];}
const checkout=resolve(import.meta.dirname,'..');
const hash=(data:string|Buffer)=>createHash('sha256').update(data).digest('hex');
const json=(value:unknown)=>JSON.stringify(value);
const inside=(path:string,root:string)=>path===root||path.startsWith(root+'/');
const bad=(code:string):never=>{throw Error(code);};
function selection(value:Selection){
  if(!value||Object.keys(value).sort().join()!=='path,root'||typeof value.root!=='string'||typeof value.path!=='string'||!value.path||isAbsolute(value.path)||value.path.split('/').some(p=>!p||p==='.'||p==='..'))bad('admission_backend_selection');
  return {...value};
}
/** Bind the checked-out files, including new nonignored modules. Kept separate
 * so tests can inspect a disposable Git fixture without changing this source. */
export function fictionalAdmissionSourceFiles(directory:string){
  directory=checkedPath(directory);
  const git=(...args:string[])=>execFileSync('git',args,{cwd:directory,encoding:'utf8',maxBuffer:4*1024*1024});
  if(resolve(git('rev-parse','--show-toplevel').trimEnd())!==directory)bad('admission_source_root');
  const paths=[...new Set(git('ls-files','--cached','--others','--exclude-standard','-z').split('\0').filter(Boolean))].sort();
  const files=paths.map(path=>{
    const absolute=checkedPath(join(directory,path));
    if(!lstatSync(absolute).isFile())bad('admission_source_file');
    return {path,sha256:hash(readFileSync(absolute))};
  });
  return {files,sourceDigest:hash(json(files))};
}
/** A dirty candidate stays visibly dirty and cannot borrow its HEAD's claims.
 * Dependencies remain a separate lockfile binding, not a content audit. */
function sourceBinding(){
  const git=(...args:string[])=>execFileSync('git',args,{cwd:checkout,encoding:'utf8',maxBuffer:4*1024*1024}).trimEnd();
  const source=fictionalAdmissionSourceFiles(checkout);
  const driver=hash(readFileSync(fileURLToPath(import.meta.url))),lock=hash(readFileSync(join(checkout,'package-lock.json')));
  const installed=join(checkout,'node_modules','.package-lock.json');
  return {commit:git('rev-parse','HEAD'),tree:git('rev-parse','HEAD^{tree}'),clean:git('status','--porcelain').length===0,
    ...source,driver,lock,node:process.version,executable:process.execPath,
    dependencies:existsSync(installed)?{directory:realpathSync(join(checkout,'node_modules')),installedLock:hash(readFileSync(installed))}:null};
}
function destination(path:string,roots:CaptureRoots,capture?:string){
  const target=checkedPath(path,true);privateDirectory(dirname(target));
  if(Object.values(roots).some(root=>inside(target,root)||inside(root,target))||capture&&(inside(target,capture)||inside(capture,target)))bad('admission_target_overlap');
  if(existsSync(target))bad('admission_target_exists');
  return target;
}
function obligations(capture:ReturnType<typeof inspectInstallationCapture>,backend:Selection){
  return capture.manifest.files.map(file=>{
    let candidateBoundary='unclassified',review='Unknown artifact: preserve exact bytes and block disposition.';
    if(file.root===backend.root&&file.path===backend.path){candidateBoundary='selected-legacy-backend';review='Per-record ownership, audience and source-version validation; a database pass excludes surrounding artifacts.';}
    else if(file.root===backend.root&&['-wal','-shm','-journal'].some(s=>file.path===backend.path+s)){candidateBoundary='selected-backend-raw-family';review='Raw recovery evidence retained; consistent snapshot is separately bound to this family.';}
    else if(file.root==='client'){candidateBoundary='client-private-candidate';review='Review credential custody, aggregate contexts, pending outputs, acknowledgments and configuration receipts. No fresh context or moved login authority follows.';}
    else if(file.root==='host'){candidateBoundary='host-private-candidate';review='Review explicit enrollment, configuration, holds and placement authority. Paths and copied metadata are provenance only.';}
    else if(file.root===backend.root&&file.path==='oauth.sqlite'){candidateBoundary='login-host-private-candidate';review='Preserve grants, spent codes, token rotation and issuer binding separately; no automatic login relocation.';}
    else if(file.root===backend.root&&/^(access|creations)\//.test(file.path)){candidateBoundary='private-operation-delivery-candidate';review='Bind original operation, credential state and exact delivery; do not replay it at a new placement.';}
    else if(file.root===backend.root&&file.path.startsWith('durable/')){candidateBoundary='task-runtime-candidate';review='Validate exact task/run/session and terminal settlement; retained conversation bytes are not a cache.';}
    else if(file.root===backend.root&&['admin.json','connection.json','initialization.json','instance.sqlite.search.json'].includes(file.path)){candidateBoundary='installation-private-candidate';review='Preserve original configuration and secrets; destination enrollment, endpoints and authority require explicit verification.';}
    return {root:file.root,path:file.path,sha256:file.sha256,bytes:file.bytes,mode:file.mode,
      ...(file.sqlite?{sqlite:file.sqlite}:{}),candidateBoundary,disposition:'preserved-awaiting-review',certifiedOwnership:false,review};
  });
}
function inspect(capture:ReturnType<typeof inspectInstallationCapture>,backend:Selection,mapping:unknown,directory:string,systemPages:SystemPage[],before:ReturnType<typeof sourceBinding>,hostRequest?:LegacyHostCustodyRequest){
  const selected=capture.manifest.files.find(f=>f.root===backend.root&&f.path===backend.path);
  const sqlite=selected?.sqlite??bad('admission_backend_not_sqlite');
  const snapshot=join(capture.directory,sqlite.snapshot),manifest=join(directory,'backend-manifest.sqlite');
  const input={captureChecksum:capture.checksum,backend,mapping,systemPages};
  writeNew(join(directory,'input.json'),input);
  let attempt:{state:string;code?:string;reason?:string;summary?:unknown},preflight:unknown,hostCustody:unknown;
  try{
    preflight=inspectLegacyConversion(snapshot,manifest);verifyLegacyConversionManifest(snapshot,manifest);
    if(hostRequest)writeNew(join(directory,'host-custody-selection.json'),hostRequest);
    const host=hostRequest?createLegacyHostCustody(capture.directory,hostRequest):undefined;
    if(host){hostCustody=legacyHostCustodyDisposition(host,snapshot).summary;writeNew(join(directory,'host-custody-summary.json'),hostCustody);}
    const token=prepareLegacyUnitConversion(snapshot,sqlite.sha256,mapping,systemPages);
    try{attempt={state:'backend-profile-accepted',summary:legacyConversionDescription(token).summary};}finally{closeLegacyUnitConversion(token);}
  }catch(error){
    const e=error as {code?:unknown;message?:unknown};attempt={state:'refused',code:typeof e.code==='string'?e.code:'admission_inspection_failed',reason:String(e.message??error)};
  }
  const after=sourceBinding();
  if(json(after)!==json(before))bad('admission_source_changed');
  if(inspectInstallationCapture(capture.directory).checksum!==capture.checksum)bad('admission_capture_changed');
  writeNew(join(directory,'source-binding.json'),before);
  const report={format:'memoir-fictional-installation-admission-1',state:'inspected',captureChecksum:capture.checksum,
    inputDigest:hash(json(input)),mappingDigest:hash(json(mapping)),teachingDigest:hash(json(systemPages)),
    backend:{...backend,snapshotSha256:sqlite.sha256,logicalDigest:sqlite.logical},
    preflight:preflight??null,attempt,...(hostRequest?{hostCustodySelectionDigest:hash(json(hostRequest)),hostCustody:hostCustody??null}:{}),artifacts:obligations(capture,backend),
    completeNamedInventory:true,artifactMappingComplete:false,conversionReady:false,
    servicesStarted:false,placementReserved:false,installed:false,retiredArtifacts:[],
    boundary:'Fictional copy-only inspection. Filename/root categories are review leads, not certified ownership. A backend profile pass is neither whole-installation conversion nor current placement, usable restoration or rollback.'};
  return report;
}
/** Current source roots are read as files only; SQLite opens captured copies. */
export function captureFictionalInstallationAdmission(request:FictionalAdmissionRequest,path:string,options:Options){
  if(options.sourceStopped!==true)bad('admission_source_stop_required');
  const roots={...request.roots},backend=selection(request.backend),mapping=JSON.parse(json(request.mapping));
  const systemPages=JSON.parse(json(options.systemPages??loadSystem())) as SystemPage[];
  const sourceBefore=installationInventory(roots),target=destination(path,roots),before=sourceBinding();
  mkdirSync(target,{mode:0o700});writeNew(join(target,'source-before.json'),sourceBefore);
  let report:ReturnType<typeof inspect>;
  try{
    const capture=captureInstallation(roots,join(target,'capture'),{sourceStopped:true});
    report=inspect(capture,backend,mapping,target,systemPages,before);
  }finally{
    const sourceAfter=installationInventory(roots);writeNew(join(target,'source-after.json'),sourceAfter);
    if(json(sourceAfter)!==json(sourceBefore))bad('admission_original_changed');
  }
  writeNew(join(target,'report.json'),report);syncDirectory(target);return report;
}
/** Recheck immutable capture/mapping/teaching with current candidate code.
 * Original roots may be unavailable; they are never opened or reactivated. */
export function recheckFictionalInstallationAdmission(previous:string,path:string,hostRequest?:LegacyHostCustodyRequest){
  previous=privateDirectory(previous);
  const input=readPrivateConfiguration(join(previous,'input.json')),prior=readPrivateConfiguration(join(previous,'report.json'));
  const capture=inspectInstallationCapture(join(previous,'capture'));
  if(prior.format!=='memoir-fictional-installation-admission-1'||prior.inputDigest!==hash(json(input))||input.captureChecksum!==capture.checksum)bad('admission_input_changed');
  const backend=selection(input.backend),target=destination(path,capture.manifest.roots,previous),before=sourceBinding();
  mkdirSync(target,{mode:0o700});
  const copied=restoreInstallationQuarantine(capture.directory,join(target,'capture'));
  writeNew(join(target,'recheck-of.json'),{reportSha256:hash(readFileSync(join(previous,'report.json'))),inputDigest:prior.inputDigest,captureChecksum:capture.checksum});
  const report=inspect(copied,backend,input.mapping,target,input.systemPages,before,hostRequest);
  writeNew(join(target,'report.json'),report);syncDirectory(target);return report;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [mode,input,output,hostSelection,...extra]=process.argv.slice(2);
  if(!input||!output||extra.length||hostSelection&&mode!=='recheck'||!['capture','recheck'].includes(mode!))throw Error('Usage: node tools/legacy-installation-admission.ts capture PRIVATE_FICTIONAL_REQUEST.json NEW_EVIDENCE | recheck PREVIOUS_EVIDENCE NEW_EVIDENCE [PRIVATE_HOST_CUSTODY_SELECTION.json]');
  const request=mode==='capture'?readPrivateConfiguration(input):undefined;
  if(mode==='capture'&&request.sourceStopped!==true)bad('admission_source_stop_required');
  const report=mode==='capture'?captureFictionalInstallationAdmission(request,output,{sourceStopped:request.sourceStopped}):recheckFictionalInstallationAdmission(input,output,hostSelection?readPrivateConfiguration(hostSelection):undefined);
  // Private diagnostics remain in the private report; stdout contains no payload.
  process.stdout.write(json({output,state:report.attempt.state,code:report.attempt.code,conversionReady:false,installed:false})+'\n');
}
