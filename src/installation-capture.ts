/** Fictional acceptance utility, not an installed backup/cutover command.
 * Opaque named-root capture and quarantine reconstruction. No Engine or clients. */
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,mkdtempSync,rmSync,openSync,closeSync,readSync,readFileSync,readdirSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {checkedPath,privateDirectory,privateFile,writeNew,syncDirectory} from './private-files.ts';
import {copyPrivate,fileDigest,snapshotDatabase} from './snapshot-files.ts';

export interface CaptureRoots {[name:string]:string;}
interface Item {root:string;path:string;kind:'directory'|'file';mode:number;sha256?:string;bytes?:number;}
interface File extends Item {kind:'file';sha256:string;bytes:number;blob:string;sqlite?:{snapshot:string;sha256:string;logical:string;};}
interface Manifest {format:'memoir-fictional-installation-capture-1';state:'complete';roots:CaptureRoots;inventory:Item[];files:File[];sourceStoppedAssertion:true;boundary:string;conversionReady:false;}
const format='memoir-fictional-installation-capture-1',sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const bad=(s:string):never=>{throw Error(s);};
const inside=(path:string,root:string)=>path===root||path.startsWith(root+'/');
const atom=(v:unknown):unknown=>typeof v==='bigint'?{integer:v.toString()}:v instanceof Uint8Array?{blob:Buffer.from(v).toString('base64')}:typeof v==='number'?{real:Object.is(v,-0)?'-0':String(v)}:typeof v==='string'?{text:v}:{null:true};
const quote=(s:string)=>'"'+s.replaceAll('"','""')+'"';
/** Stable typed cells in source row order; VACUUM may compact implicit rowid gaps. */
export function sqliteLogicalDigest(path:string){
 privateFile(path);const db=new DatabaseSync(path,{readOnly:true});
 try{
  db.exec('BEGIN');const h=createHash('sha256');
  const add=(v:unknown)=>h.update(JSON.stringify(v)+'\n');
  // Application format/identity are semantic even when all table rows match.
  add({userVersion:db.prepare('PRAGMA user_version').get()!.user_version,applicationId:db.prepare('PRAGMA application_id').get()!.application_id});
  const schema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name").all();add(schema);
  const integrity=db.prepare('PRAGMA integrity_check').all();if(integrity.length!==1||integrity[0]!.integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)bad('capture_sqlite_integrity');
  for(const row of schema.filter(r=>r.type==='table')){
   const name=String(row.name);add(name);const without=/\bWITHOUT\s+ROWID\b/i.test(String(row.sql));
   const columns=db.prepare(`PRAGMA table_info(${quote(name)})`).all().map(r=>String(r.name));
   const order=without?columns.map(quote).join(','):'rowid';
   const query=db.prepare(`SELECT ${columns.map((c,i)=>`${quote(c)} AS ${quote(String(i))}`).join(',')} FROM ${quote(name)} ORDER BY ${order}`);query.setReadBigInts(true);
   for(const values of query.iterate())add(Object.entries(values).map(([key,value])=>[key,atom(value)]));
  }
  db.exec('COMMIT');return h.digest('hex');
 }finally{db.close();}
}
function isSQLite(path:string){const fd=openSync(path,'r'),bytes=Buffer.alloc(16);try{return readSync(fd,bytes,0,16,0)===16&&bytes.equals(Buffer.from('SQLite format 3\0'));}finally{closeSync(fd);}}
/** Open only a disposable copy of captured bytes: SQLite can mutate SHM even
 * on a read-only connection. Preserve raw sidecars as evidence, not attached to
 * the verified output snapshot. Source quiescence is still an explicit premise. */
function withCapturedSQLite<T>(directory:string,file:File,files:File[],action:(database:string)=>T):T{
 const scratch=mkdtempSync(join(realpathSync(tmpdir()),'memoir-capture-sqlite-')),database=join(scratch,'database');
 try{
  copyPrivate(join(directory,file.blob),database);
  for(const suffix of ['-wal','-shm','-journal']){const sidecar=files.find(f=>f.root===file.root&&f.path===file.path+suffix);if(sidecar)copyPrivate(join(directory,sidecar.blob),database+suffix);}
  return action(database);
 }finally{rmSync(scratch,{recursive:true,force:true});}
}
/** Consistent snapshots are retained evidence too. Inspect only a fresh byte
 * copy; even a read-only SQLite open may create or change sidecars. */
function snapshotLogicalDigest(path:string){
 const scratch=mkdtempSync(join(realpathSync(tmpdir()),'memoir-capture-sqlite-')),database=join(scratch,'database');
 try{copyPrivate(path,database);return sqliteLogicalDigest(database);}
 finally{rmSync(scratch,{recursive:true,force:true});}
}
function rootsLexical(roots:CaptureRoots,target?:string){
 const entries=Object.entries(roots);if(!entries.length||entries.some(([name,path])=>!(/^[a-z][a-z0-9-]{0,63}$/).test(name)||typeof path!=='string'||!isAbsolute(path)||resolve(path)!==path))bad('capture_roots');
 const paths=Object.values(roots);if(paths.some((path,i)=>paths.some((other,j)=>i!==j&&(inside(path,other)||inside(other,path)))))bad('capture_overlapping_roots');
 if(target&&paths.some(path=>inside(target,path)||inside(path,target)))bad('capture_target_overlap');
}
function rootsChecked(roots:CaptureRoots,target?:string){
 rootsLexical(roots,target);
 const entries=Object.entries(roots);if(!entries.length||entries.some(([name,path])=>!(/^[a-z][a-z0-9-]{0,63}$/).test(name)||!isAbsolute(path)))bad('capture_roots');
 const paths=entries.map(([,path])=>privateDirectory(path));
 if(paths.some((path,i)=>path!==realpathSync(path)||paths.some((other,j)=>i!==j&&(inside(path,other)||inside(other,path)))))bad('capture_overlapping_roots');
 if(target&&paths.some(path=>inside(target,path)||inside(path,target)))bad('capture_target_overlap');
 return Object.fromEntries(entries.map(([name],i)=>[name,paths[i]!])) as CaptureRoots;
}
export function installationInventory(roots:CaptureRoots):Item[]{
 const result:Item[]=[];
 for(const [root,base] of Object.entries(rootsChecked(roots)).sort()){
  const walk=(path:string)=>{
   checkedPath(path);const s=lstatSync(path),rel=relative(base,path);
   if(s.isDirectory()){privateDirectory(path);result.push({root,path:rel,kind:'directory',mode:s.mode&0o777});for(const child of readdirSync(path).sort())walk(join(path,child));}
   else if(s.isFile()){privateFile(path);result.push({root,path:rel,kind:'file',mode:s.mode&0o777,bytes:s.size,sha256:fileDigest(path)});}
   else bad('capture_special_file');
  };walk(base);
 }
 return result;
}
function fresh(path:string){const target=checkedPath(path,true);privateDirectory(dirname(target));mkdirSync(target,{mode:0o700});syncDirectory(dirname(target));return target;}
function artifacts(directory:string){
 const out:string[]=[];for(const folder of ['blobs','snapshots']){
  privateDirectory(join(directory,folder));for(const name of readdirSync(join(directory,folder)).sort()){privateFile(join(directory,folder,name));out.push(folder+'/'+name);}
 }return out.sort();
}
function writeManifest(directory:string,manifest:Manifest){writeNew(join(directory,'manifest.json'),{sha256:sha(JSON.stringify(manifest)),manifest});syncDirectory(directory);}
export function captureInstallation(roots:CaptureRoots,destination:string,options:{sourceStopped:boolean;afterCopy?:()=>void}){
 if(options.sourceStopped!==true)bad('capture_source_stop_required');
 const target=resolve(destination),bound=rootsChecked(roots,target),before=installationInventory(bound),directory=fresh(target);mkdirSync(join(directory,'blobs'),{mode:0o700});mkdirSync(join(directory,'snapshots'),{mode:0o700});
 const files:File[]=[];
 // Keep raw bytes of every artifact, including SQLite sidecars. They are opaque
 // evidence, never reattached to the consistent snapshot during reconstruction.
 for(const item of before.filter((i):i is Item&{sha256:string;bytes:number}=>i.kind==='file')){
  const source=join(bound[item.root]!,item.path),blob=`blobs/${String(files.length).padStart(6,'0')}`;
  copyPrivate(source,join(directory,blob));if(fileDigest(join(directory,blob))!==item.sha256)bad('capture_source_changed');
  files.push({...item,kind:'file',blob});
 }
 for(const file of files){if(!isSQLite(join(directory,file.blob)))continue;
  const snapshot=`snapshots/${String(files.indexOf(file)).padStart(6,'0')}.sqlite`;
  const logical=withCapturedSQLite(directory,file,files,path=>{
   const before=sqliteLogicalDigest(path);snapshotDatabase(path,join(directory,snapshot));
   if(snapshotLogicalDigest(join(directory,snapshot))!==before||sqliteLogicalDigest(path)!==before)bad('capture_sqlite_changed');return before;
  });
  file.sqlite={snapshot,sha256:fileDigest(join(directory,snapshot)),logical};
 }
 options.afterCopy?.();
 if(JSON.stringify(installationInventory(bound))!==JSON.stringify(before))bad('capture_source_changed');
 const manifest:Manifest={format,state:'complete',roots:bound,inventory:before,files,sourceStoppedAssertion:true,boundary:'Complete only for explicitly named roots. Raw artifacts remain opaque; SQLite snapshots preserve typed logical rows. No global fence, ownership mapping, activation, serving restore or rollback is established.',conversionReady:false};
 writeManifest(directory,manifest);return inspectInstallationCapture(directory);
}
export function inspectInstallationCapture(path:string){
 const directory=privateDirectory(path);privateFile(join(directory,'manifest.json'));
 const packet=JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8')),m=packet.manifest as Manifest;
 if(m?.format!==format||m.state!=='complete'||m.conversionReady!==false||m.sourceStoppedAssertion!==true||packet.sha256!==sha(JSON.stringify(m))||!Array.isArray(m.files)||!Array.isArray(m.inventory))bad('capture_manifest');
 rootsLexical(m.roots);
 const seen=new Set<string>();
 for(const item of m.inventory){
  if(!item||!Object.hasOwn(m.roots,item.root)||typeof item.path!=='string'||item.path!==''&&(isAbsolute(item.path)||item.path.split('/').some(p=>!p||p==='.'||p==='..'))||!['file','directory'].includes(item.kind)||!Number.isInteger(item.mode)||(item.mode&0o077)!==0||item.mode<0||item.mode>0o777)bad('capture_manifest');
  const key=item.root+'\0'+item.path;if(seen.has(key))bad('capture_manifest');seen.add(key);
  if(item.kind==='file'&&(typeof item.sha256!=='string'||!/^[a-f0-9]{64}$/.test(item.sha256)||!Number.isSafeInteger(item.bytes)||item.bytes!<0))bad('capture_manifest');
  if(item.path===''&&item.kind!=='directory')bad('capture_manifest');
 }
 for(const root of Object.keys(m.roots))if(!m.inventory.some(i=>i.root===root&&i.path===''&&i.kind==='directory'))bad('capture_manifest');
 for(const item of m.inventory)if(item.path&&!m.inventory.some(i=>i.root===item.root&&i.kind==='directory'&&i.path===(dirname(item.path)==='.'?'':dirname(item.path))))bad('capture_manifest');
 const declared=m.inventory.filter(i=>i.kind==='file');if(declared.length!==m.files.length)bad('capture_manifest');
 for(let i=0;i<declared.length;i++){const {blob,sqlite,...item}=m.files[i]!;if(JSON.stringify(item)!==JSON.stringify(declared[i]))bad('capture_manifest');}
 const expected:string[]=[];
 for(const file of m.files){
  if(!/^blobs\/\d{6}$/.test(file.blob)||expected.includes(file.blob))bad('capture_manifest');expected.push(file.blob);
  if(fileDigest(join(directory,file.blob))!==file.sha256||lstatSync(join(directory,file.blob)).size!==file.bytes)bad('capture_artifact_changed');
  if(isSQLite(join(directory,file.blob))!==!!file.sqlite)bad('capture_sqlite_mapping');
  if(file.sqlite){if(!/^snapshots\/\d{6}\.sqlite$/.test(file.sqlite.snapshot)||expected.includes(file.sqlite.snapshot))bad('capture_manifest');expected.push(file.sqlite.snapshot);
   if(fileDigest(join(directory,file.sqlite.snapshot))!==file.sqlite.sha256||snapshotLogicalDigest(join(directory,file.sqlite.snapshot))!==file.sqlite.logical||withCapturedSQLite(directory,file,m.files,sqliteLogicalDigest)!==file.sqlite.logical)bad('capture_artifact_changed');}
 }
 if(JSON.stringify(artifacts(directory))!==JSON.stringify(expected.sort())||readdirSync(directory).sort().join()!=='blobs,manifest.json,snapshots')bad('capture_artifact_set');
 return {directory,checksum:packet.sha256 as string,manifest:m,captureComplete:true,artifactMappingComplete:false,conversionReady:false};
}
/** Reconstruct only the inert container; never original paths or runnable layout. */
export function restoreInstallationQuarantine(capture:string,destination:string){
 const source=inspectInstallationCapture(capture),target=resolve(destination);rootsLexical(source.manifest.roots,target);
 if(inside(target,source.directory)||inside(source.directory,target))bad('capture_target_overlap');
 const directory=fresh(target);mkdirSync(join(directory,'blobs'),{mode:0o700});mkdirSync(join(directory,'snapshots'),{mode:0o700});
 for(const file of artifacts(source.directory))copyPrivate(join(source.directory,file),join(directory,file));
 // Revalidate source after reading it; no completed target marker on drift.
 if(inspectInstallationCapture(source.directory).checksum!==source.checksum)bad('capture_source_changed');
 writeManifest(directory,source.manifest);const verified=inspectInstallationCapture(directory);
 return {...verified,state:'quarantined-unactivated',originalPathsRecreated:false,engineHold:false,servicesStarted:false};
}
