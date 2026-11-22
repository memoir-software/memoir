/** Reviewed legacy-host origin binding. Captured files, never historical paths,
 * supply local runtime custody. This assertion is not cryptographic origin proof. */
import type {DatabaseSync} from 'node:sqlite';
import {isAbsolute,join,resolve} from 'node:path';
import type {inspectInstallationCapture} from './installation-capture.ts';
import {storedRow} from './content.ts';
import {digest,fail,type RecordRow} from './store.ts';
import {fields} from './removal-shapes.ts';
import {validateDurableFile} from './runtime-artifacts.ts';

export interface LegacyRuntimeSelection {root:string;sourceRoot:string;reviewedBy:string;rationale:string;}
export interface LegacyRuntimeArtifact {run:string;memoir:string;file:string;rowDigest:string;path:string;state:'absent'|'retained';snapshotSha256?:string;logicalDigest?:string;}
export interface LegacyRuntimeDisposition {selection:LegacyRuntimeSelection;artifacts:LegacyRuntimeArtifact[];files:Map<string,{source:string;sha256:string}>;}
const need=(ok:unknown,message:string)=>{if(!ok)fail('legacy_runtime_custody',message);};
type Capture=ReturnType<typeof inspectInstallationCapture>;
export function inspectLegacyRuntimeCustody(capture:Capture,db:DatabaseSync,backend:{root:string;path:string},selection:LegacyRuntimeSelection):LegacyRuntimeDisposition {
  need(fields(selection,['root','sourceRoot','reviewedBy','rationale'])&&selection.root===backend.root&&
    typeof selection.sourceRoot==='string'&&isAbsolute(selection.sourceRoot)&&resolve(selection.sourceRoot)===selection.sourceRoot&&
    [selection.reviewedBy,selection.rationale].every(v=>typeof v==='string'&&v.trim()&&v.length<=4000),'An explicit reviewed original-host root binding is required.');
  const artifacts:LegacyRuntimeArtifact[]=[],files:LegacyRuntimeDisposition['files']=new Map(),known=new Set<string>();
  for(const raw of db.prepare("SELECT * FROM records WHERE kind='runner' ORDER BY id").iterate()){
    const r=storedRow<RecordRow>(db,raw),path=`durable/${r.id}.sqlite`,file=r.data.durable?.file;
    need(/^run_[a-f0-9]{32}$/.test(r.id)&&r.data.durable?.format==='pi-durable-1.2.0'&&file===join(selection.sourceRoot,path),'Runtime path differs from the reviewed original host root.');
    // This verifies captured-file identity and integrity only; it neither
    // reconstructs old execution nor authorizes installation or resumption.
    const captured=capture.manifest.files.find(f=>f.root===selection.root&&f.path===path);
    const artifact:LegacyRuntimeArtifact={run:r.id,memoir:r.memoir,file,rowDigest:digest(JSON.stringify(r)),path,state:captured?'retained':'absent'};
    known.add(path);
    if(captured){
      need(captured.sqlite,'Retained runtime file is not a consistent captured SQLite snapshot.');
      const sqlite=captured.sqlite!,source=join(capture.directory,sqlite.snapshot);validateDurableFile(source,r.id);
      artifact.snapshotSha256=sqlite.sha256;artifact.logicalDigest=sqlite.logical;files.set(r.id,{source,sha256:sqlite.sha256});
    }
    artifacts.push(artifact);
  }
  need(artifacts.length>0,'No original runtime records belong to this custody selection.');
  for(const item of capture.manifest.inventory.filter(i=>i.root===selection.root&&(i.path==='durable'||i.path.startsWith('durable/')))){
    if(item.path==='durable'){need(item.kind==='directory','Invalid captured durable directory.');continue;}
    const base=item.path.replace(/-(wal|shm|journal)$/,'');
    need(item.kind==='file'&&known.has(base)&&capture.manifest.files.some(f=>f.root===selection.root&&f.path===base),'Unknown, nested or orphan captured runtime artifact.');
  }
  return {selection:JSON.parse(JSON.stringify(selection)),artifacts,files};
}
