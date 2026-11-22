/** Offline current-page account capture. This is not a legacy SQLite snapshot,
 * a whole-instance export, or evidence of operational holds/access authority. */
import {readFileSync} from 'node:fs';
import {digest,row,fail,type RecordRow} from './store.ts';
import {checkedPath,privateFile} from './private-files.ts';
import {citations,type Page} from './pages.ts';
import {fields} from './removal-shapes.ts';
import {foreignDoorAliasId,validForeignDoorAlias} from './foreign-references.ts';
import {loadSystem,validateSystemPages,type SystemPage} from './system.ts';
import {createUnitInstallation,type UnitCreationOptions} from './unit-creation.ts';
import {reviewedMemoryMapping,validateCurrentTree,importedBaseline,retainMemoryUnitInput,memoryInputDescription,closeMemoryUnitInput,importStamp,type MemoryUnitSummary} from './memory-unit-input.ts';

interface CurrentPages {
  format:'memoir-current-pages-1';contentRevision:number;memoir:{id:string;name:string;index:string};
  pages:Page[];destinations:Record<string,{title:string;memoirName:string}>;
  sources:{id:string;data:{description:string}}[];
}
interface PublicSource {id:string;description:string;content:string;captured:string;contentSha256:string;contentUtf8Bytes:number;}
export interface AccountCurrentInput {
  format:'memoir-account-current-input-1';
  catalog:{format:'memoir-catalog-1';items:{id:string;name:string;kind:string;index:string;home:boolean;tree:boolean}[];next:null;readingCredit:false};
  ordinary:{before:CurrentPages;after:CurrentPages;sources:PublicSource[]};
  editor:{before:CurrentPages;after:CurrentPages;sources:PublicSource[]};
  interval:{pagesBeforeAt:string;sourcesStartedAt:string;sourcesFinishedAt:string;pagesAfterAt:string};
  foreignTargets:{memoir:{id:string;name:string;index:string};route:string;contentRevision:number;pages:{id:string;name:string}[]}[];
}
/** Object-key order is immaterial; array order and every captured field count. */
export function accountCaptureDigest(value:unknown):string {
  const canonical=(v:any):any=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
  return digest(JSON.stringify(canonical(value)));
}
const need=(ok:unknown,message:string)=>{if(!ok)fail('account_current_profile',message);};
const identity=(v:unknown,prefix:string)=>typeof v==='string'&&new RegExp('^'+prefix+'_[a-f0-9]{32}$').test(v);
const revision=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0;
export function prepareAccountCurrentInput(input:unknown,inputSha256:string,reviewedMapping:unknown,systemPages:SystemPage[]=loadSystem()) {
  const capture=JSON.parse(JSON.stringify(input)) as AccountCurrentInput,mapping=reviewedMemoryMapping(reviewedMapping);
  systemPages=JSON.parse(JSON.stringify(systemPages));validateSystemPages(systemPages);
  need(/^[a-f0-9]{64}$/.test(inputSha256),'A reviewed capture SHA-256 is required.');
  need(fields(capture,['format','catalog','ordinary','editor','interval','foreignTargets'])&&capture.format==='memoir-account-current-input-1'&&mapping.history.mode==='current-state-only','This profile accepts only a reviewed account current-state capture.');
  const {catalog,interval}=capture;
  need(fields(catalog,['format','items','next','readingCredit'])&&catalog.format==='memoir-catalog-1'&&Array.isArray(catalog.items)&&catalog.next===null&&catalog.readingCredit===false&&new Set(catalog.items.map(x=>x.id)).size===catalog.items.length,'A complete account scope catalog is required.');
  need(fields(interval,['pagesBeforeAt','sourcesStartedAt','sourcesFinishedAt','pagesAfterAt'])&&Object.values(interval).every(importStamp)&&interval.pagesBeforeAt<=interval.sourcesStartedAt&&interval.sourcesStartedAt<=interval.sourcesFinishedAt&&interval.sourcesFinishedAt<=interval.pagesAfterAt,'Source retrieval must be bracketed by the page captures.');
  const records:RecordRow[]=[],ids=new Set<string>(),ordinary=capture.ordinary?.before?.memoir?.id,editor=capture.editor?.before?.memoir?.id;
  need(identity(ordinary,'m')&&identity(editor,'m')&&ordinary!==editor&&ordinary===mapping.memoir,'Ordinary and private editor scopes must be distinct and explicitly selected.');
  const add=(r:RecordRow)=>{need(!ids.has(r.id),'Duplicate or colliding retained identity.');ids.add(r.id);records.push(r);};
  const systems=new Set(systemPages.map(p=>'sys_'+p.name));
  for(const [scope,kind] of [[capture.ordinary,'ordinary'],[capture.editor,'manager']] as const){
    need(fields(scope,['before','after','sources'])&&Array.isArray(scope.sources),'Invalid scoped capture.');
    const a=scope.before,b=scope.after;
    need(fields(a,['format','contentRevision','memoir','pages','destinations','sources'])&&a.format==='memoir-current-pages-1'&&revision(a.contentRevision)&&Array.isArray(a.pages)&&Array.isArray(a.sources)&&a.destinations&&typeof a.destinations==='object'&&!Array.isArray(a.destinations)&&fields(a.memoir,['id','name','index'])&&identity(a.memoir.index,'p')&&typeof a.memoir.name==='string'&&!!a.memoir.name,'Invalid current-pages payload.');
    need(b&&a.contentRevision===b.contentRevision&&accountCaptureDigest(a)===accountCaptureDigest(b),'Current pages changed during source capture.');
    const item=catalog.items.find(x=>x.id===a.memoir.id);
    need(item&&item.kind===kind&&item.index===a.memoir.index&&item.tree===true,'Captured tree differs from its authenticated account catalog.');
    // These are native import-observation metadata, not reconstructed old creation/epoch fields.
    add(row('memoir',a.memoir.id,a.memoir.id,{name:a.memoir.name,index:a.memoir.index,kind:kind==='manager'?'editor':kind,budget:ordinary,editor,epoch:0,created:mapping.reviewedAt}));
    for(const p of a.pages){need(identity(p?.id,'p'),'Invalid page identity.');add(row('page',p.id,a.memoir.id,p));}
    validateCurrentTree(records,a.memoir.id,a.memoir.index);
    const cited=new Set(a.pages.flatMap(p=>[...citations(p.body).values()])),references=new Map(a.sources.map(s=>[s.id,s]));
    need(references.size===a.sources.length&&references.size===cited.size&&[...cited].every(id=>references.has(id))&&scope.sources.length===cited.size,'Every cited source, and only cited sources, must be captured in its audience.');
    const seen=new Set<string>();
    for(const s of scope.sources){
      need(fields(s,['id','description','content','captured','contentSha256','contentUtf8Bytes'])&&identity(s.id,'s')&&typeof s.description==='string'&&typeof s.content==='string'&&importStamp(s.captured)&&s.contentSha256===digest(s.content)&&s.contentUtf8Bytes===Buffer.byteLength(s.content)&&cited.has(s.id)&&!seen.has(s.id),'Invalid exact public source capture.');seen.add(s.id);
      const ref=references.get(s.id);need(ref&&fields(ref,['id','data'])&&fields(ref.data,['description'])&&typeof ref.data.description==='string'&&[...ref.data.description].length<=221,'Invalid raw current-reference description prefix.');
      add(row('source',s.id,a.memoir.id,{description:s.description,content:s.content,captured:s.captured,origin:null,importedAttribution:{submittedBy:null,submitterName:null,origin:null,unavailable:['recordActor','submittedBy','submitterName','origin','fullRawDescription'],descriptionKind:'public-source-read-presentation',rawDescriptionPrefix:ref!.data.description,captureKind:'public-source-read',captureDigest:accountCaptureDigest({public:s,reference:ref})}}));
    }
  }
  need(Array.isArray(capture.foreignTargets),'Foreign targets must be explicitly reviewed.');
  const targets=new Map<string,{memoir:string;page:string;name:string;route:string}>(),routes=new Set<string>();
  for(const target of capture.foreignTargets){
    need(fields(target,['memoir','route','contentRevision','pages'])&&fields(target.memoir,['id','name','index'])&&identity(target.memoir.id,'m')&&![ordinary,editor].includes(target.memoir.id)&&identity(target.memoir.index,'p')&&typeof target.memoir.name==='string'&&!!target.memoir.name&&typeof target.route==='string'&&/^[a-zA-Z0-9_-]+$/.test(target.route)&&target.route!=='system'&&!routes.has(target.route)&&revision(target.contentRevision)&&Array.isArray(target.pages),'Invalid authenticated foreign target catalog.');routes.add(target.route);
    for(const p of target.pages){need(fields(p,['id','name'])&&identity(p.id,'p')&&!targets.has(p.id)&&!ids.has(p.id),'Duplicate, shadowed or invalid foreign page identity.');targets.set(p.id,{memoir:target.memoir.id,page:p.id,name:p.name,route:target.route});}
  }
  const used=new Set<string>();
  for(const p of records.filter(r=>r.kind==='page')){
    for(const dependency of [...(p.data.parent?[p.data.parent]:[]),...p.data.requires])need(records.some(r=>r.kind==='page'&&r.id===dependency&&r.memoir===p.memoir)||systems.has(dependency),'External parent or required references need another reviewed profile.');
    for(const link of p.data.links){
      if(records.some(r=>r.kind==='page'&&r.id===link.target&&r.memoir===p.memoir)||systems.has(link.target))continue;
      const target=targets.get(link.target);need(link.door&&target&&!ids.has(link.target),'Unmapped or nonoptional external reference.');
      const key=foreignDoorAliasId(p.memoir,link.target);if(ids.has(key))continue;
      const alias=row('foreign-door-alias',key,p.memoir,{...target!,binding:link.target},'','','retained');need(validForeignDoorAlias(alias,p.memoir),'Invalid optional foreign alias.');add(alias);used.add(link.target);
    }
  }
  need(used.size===targets.size,'Unused foreign target mapping.');
  const history=importedBaseline(records,accountCaptureDigest([inputSha256,mapping.history]));
  const limitations=['prior-page-revisions-retirements-and-retired-only-memory-omitted','old-publication-packets-and-work-history-omitted','uncited-sources-not-captured-counts-unknown','source-record-actor-origin-and-submitter-metadata-unavailable','source-descriptions-publicly-presented-raw-reference-prefix-retained','legacy-memoir-creation-metadata-unavailable-native-observation-used','operational-holds-grants-and-full-instance-state-not-attested','retired-guidance-omitted-per-reviewed-disposition','old-access-funding-and-administrative-receipts-not-imported','old-fixed-teaching-and-host-client-state-not-imported','no-live-cutover-or-service-provider-activation'];
  const summary:MemoryUnitSummary={format:'memoir-memory-import-result-1',profile:'account-current-state-v1',memoir:ordinary,sourceSnapshotSha256:inputSha256,coverageDigest:accountCaptureDigest(capture),records:records.length,history:history.length,historyMode:'current-state-only',omitted:{},omissionDigest:accountCaptureDigest(limitations),conversionReady:false,teaching:{mode:'fresh',targetFingerprint:digest(JSON.stringify(systemPages))},limitations};
  return retainMemoryUnitInput({mapping,systemPages,summary,records,history,name:capture.ordinary.before.memoir.name,ordinaryRoot:capture.ordinary.before.memoir.index,editor,editorRoot:capture.editor.before.memoir.index});
}
export function convertAccountCurrentUnit(path:string,sha256:string,directory:string,operation:string,mapping:unknown,options:Omit<UnitCreationOptions,'archiveSeed'|'conversion'>={}){
  need(!Object.hasOwn(options,'hostCustody'),'Runtime custody is separate from account capture import.');
  path=checkedPath(path);privateFile(path);const bytes=readFileSync(path);need(digest(bytes.toString('utf8'))===sha256,'The capture differs from its reviewed SHA-256.');
  const token=prepareAccountCurrentInput(JSON.parse(bytes.toString('utf8')),sha256,mapping,options.systemPages??loadSystem());
  try{need(digest(readFileSync(path,'utf8'))===sha256,'The capture changed during preparation.');const d=memoryInputDescription(token),result=createUnitInstallation(directory,token.name,operation,d.owner,{...options,conversion:token});return {...result,conversion:d.summary};}
  finally{closeMemoryUnitInput(token);}
}
