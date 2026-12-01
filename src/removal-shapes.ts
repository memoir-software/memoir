/** Validation at the incidental/global boundary; local worker evidence stays whole. */
import {validLegacyContract as validContract,validLegacySharedTeaching as validSharedTeaching} from './legacy-command-contract.ts';
import {validSystemDelivery} from './system-delivery.ts';
import {USD_BASIS} from './dollar-accounting.ts';
import {fail,type RecordRow} from './store.ts';
import {validForeignReference,validForeignDoorAlias,validRouteReservation,validDeliveredDoors} from './foreign-references.ts';
import {validatePortableGrant} from './delegated-config.ts';
export const object=(v:any)=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export const fields=(v:any,required:string[],optional:string[]=[])=>object(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>[...required,...optional].includes(k));
const date=(v:any)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const hash=(v:any)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const text=(v:any)=>typeof v==='string';
const texts=(v:any)=>Array.isArray(v)&&v.every(text);
const count=(v:any)=>Number.isSafeInteger(v)&&v>=0;
const bad=(family:string):never=>fail('removal_unsupported',`Unsupported removal shape: ${family}. No erasure was performed.`);
export interface RemovalLookup {get(id:any):RecordRow|undefined;hasContext(actor:string,context:string):boolean;}
export function validateRemovalRow(r:RecordRow,rows:RemovalLookup){
  const d=r.data,kind=r.kind,known=(id:any,k:string)=>typeof id==='string'&&rows.get(id)?.kind===k;
  const keys:Record<string,[string[],string[]?]>={
    budget:[['balance'],['accountingBasis']],
    'alignment-state':[['reviewed','checked','notBefore','pending'],['fingerprint','connections']],
    revision:[['page','reason'],['retired','reconciliation']],
    page:[['id','memoir','title','name','body','parent','requires','links','revision','updated']],
    credential:[['account'],['memoirs']],session_credential:[['session']],
    session:[['account','memoir','role','task','context','tokenHash','entry','closedWriting'],['accountCredentialHash','readingGroup','remoteCredentialHash','delegatedAuthorization','remoteHandleScope','sharedTeaching','systemPresentations','workerTeaching']],
    source:[['description','content','captured','origin']],'reading-binding':[['target','name']],
    grant:[['target','available'],['name']],'remote-reader':[['session','token','role'],['preparationTarget']], 'remote-read-credential':[['label']],
    'delegated-binding':[['context']], 'dogfood-session':[['context']], 'dogfood-context':[['role','started','closed'],['host']],
    'history-read':[['snapshot','revision']], 'read-version':[['page','revision']], 'source-credit':[['source']],
    'inspection-credit':[['version','intervals','complete']], 'source-passage':[['source','version','offset','end']],
    'page-day':[['externalReads','internalReads','externalContexts','internalContexts','edits']],
  };
  const spec=keys[kind];if(spec&&!fields(d,spec[0],spec[1]))bad(kind);
  // Historical released worker accounts had no login token. Do not accept a
  // non-null old token field as if it had no remaining authentication meaning.
  if((kind==='account'||kind==='memoir')&&d.idleMinutes!==undefined&&
    (!Number.isSafeInteger(d.idleMinutes)||d.idleMinutes<1||d.idleMinutes>10080))bad(kind);
  if(kind==='account'&&!fields(d,['name','owner'],['credentialModel','saving','idleMinutes'])&&
    !(fields(d,['name','owner','tokenHash'])&&d.owner===false&&d.tokenHash===null))bad(kind);
  // Sender attribution was added prospectively; old submitted feedback keeps
  // its exact original testimony and independent developer audience.
  if(kind==='developer-feedback'&&!fields(d,['text','at','role'],['host'])&&!fields(d,['text','at','role','account','memoir'],['host']))bad(kind);
  if(kind==='revision'&&d.reconciliation!==undefined){
    const c=d.reconciliation,previous=rows.get(c?.previousRevision),update=rows.get(c?.update);
    if(r.memoir!=='system'||d.retired!==true||!fields(c,['kind','observedAt','update','previousRevision','retirementRecord','originalRetirementTime','originalRetirementReason'])||
      c.kind!=='observed-retired-system-state'||!date(c.observedAt)||!text(c.update)||!text(c.previousRevision)||
      c.retirementRecord!==null||c.originalRetirementTime!==null||c.originalRetirementReason!==null||d.reason!==`system-retirement-reconciliation:${c.update}`||
      previous?.kind!=='revision'||previous.memoir!=='system'||previous.parent!==r.parent||update?.kind!=='teaching-update'||update.memoir!=='system')bad('revision-reconciliation');
  }
  if(kind==='credential'&&(!known(d.account,'account')||rows.get(d.account)!.memoir!==r.memoir))bad('credential-owner');
  if(kind==='session_credential'&&(!known(d.session,'session')||rows.get(d.session)!.memoir!==r.memoir||rows.get(d.session)!.data.tokenHash!==r.id))bad('session-credential-owner');
  if(kind==='session'&&(d.account!==r.actor||d.memoir!==r.memoir||r.parent!==(d.task??'')))bad('session-owner');
  if(kind==='session'&&(d.sharedTeaching!==undefined&&(!Array.isArray(d.sharedTeaching)||d.sharedTeaching.length>2||!d.sharedTeaching.every(validSharedTeaching))||d.systemPresentations!==undefined&&(!Array.isArray(d.systemPresentations)||!d.systemPresentations.every(validSystemDelivery))))bad('session-teaching');
  if(kind==='session'&&d.workerTeaching!==undefined&&(!fields(d.workerTeaching,['source','pages'])||!validContract(d.workerTeaching.source,true)||!Array.isArray(d.workerTeaching.pages)||d.workerTeaching.pages.length>512||!d.workerTeaching.pages.every(validSystemDelivery)))bad('session-worker-teaching');
  if(kind==='runner'){const t=rows.get(r.parent),s=rows.get(d.session);if(t?.kind!=='task'||s?.kind!=='session'||t.memoir!==r.memoir||s.memoir!==r.memoir||s.actor!==r.actor||s.parent!==t.id)bad('runner-owner');}
  if(kind==='budget'&&(!Number.isSafeInteger(d.balance)||d.accountingBasis!==undefined&&d.accountingBasis!==USD_BASIS))bad(kind);
  if(kind==='page'&&(d.id!==r.id||d.memoir!==r.memoir||!texts(d.requires)||!Array.isArray(d.links)||!d.links.every((x:any)=>fields(x,['target','door'])&&text(x.target)&&typeof x.door==='boolean')))bad(kind);
  if(kind==='revision'){if(!d.page||r.parent!==d.page.id)bad(kind);validateRemovalRow({...r,id:d.page.id,kind:'page',data:d.page},rows);}
  if(kind==='memoir'){
    const system=d.kind==='system';
    if(!fields(d,system?['name','index','kind','budget','epoch','fingerprint','readers','views']:['name','index','kind','budget','manager','guidance','writing','epoch','created'],system?[]:['saving','idleMinutes','onboardingOffers'])||d.onboardingOffers!==undefined&&d.onboardingOffers!==false)bad(kind);
  }
  if(kind==='remote-reader'&&d.preparationTarget!==undefined&&!known(d.preparationTarget,'page'))bad(kind);
  if(kind==='reading-binding'&&(!text(d.name)||!known(d.target,'memoir')))bad(kind);
  if(kind==='reading-reservation'&&!validRouteReservation(r))bad(kind);
  if(kind==='foreign-reference'&&!validForeignReference(r,r.memoir)||kind==='foreign-door-alias'&&!validForeignDoorAlias(r,r.memoir))bad(kind);
  if(kind==='delegated-read-grant')validatePortableGrant(r,r.memoir);
  if(kind==='resource'){
    if(!fields(d,['available'],['providerRetry','recentFailures','answers','answersUntil'])||typeof d.available!=='boolean'||
      d.answers!==undefined&&!count(d.answers)||d.answersUntil!==undefined&&!date(d.answersUntil)||
      d.recentFailures!==undefined&&(!Array.isArray(d.recentFailures)||!d.recentFailures.every(date)))bad(kind);
    if(d.providerRetry!==undefined&&(!fields(d.providerRetry,['attempt','at','nextRetryAt'],['scope','startedAt','suspendedMs'])||d.providerRetry.suspendedMs!==undefined&&!count(d.providerRetry.suspendedMs)||!count(d.providerRetry.attempt)||!date(d.providerRetry.at)||!date(d.providerRetry.nextRetryAt)||d.providerRetry.startedAt!==undefined&&!date(d.providerRetry.startedAt)||d.providerRetry.scope!==undefined&&d.providerRetry.scope!=='task'))bad(kind);
  }
  if(kind==='incident'&&d.availability!==undefined){
    if(!fields(d,['availability','scope','code','origin','at'],['task','run','recovery','continuedAt'])||
      !['processing_paused','unavailable'].includes(d.availability)||!['memoir','instance'].includes(d.scope)||
      (d.scope==='instance'?r.memoir!=='':rows.get(r.memoir)?.kind!=='memoir')||r.actor!=='host'||
      !text(d.code)||!text(d.origin)||!date(d.at)||d.task!==undefined&&!text(d.task)||d.run!==undefined&&!text(d.run)||
      r.parent!==(d.task??'')||d.recovery!==undefined&&!text(d.recovery)||d.continuedAt!==undefined&&!date(d.continuedAt))bad(kind);
  }
  if(kind==='availability-recovery'){
    const c=d.confirmation,result=d.result;
    if(!fields(d,['incidents','confirmation','at','review','emergencyHash','result'])||r.memoir!==''&&rows.get(r.memoir)?.data.kind!=='ordinary'||r.actor!=='host'||r.parent!==''||r.state!=='finished'||
      !texts(d.incidents)||new Set(d.incidents).size!==d.incidents.length||!hash(d.review)||r.id!==`availability-recovery:${d.review}`||!date(d.at)||
      d.emergencyHash!==null&&!hash(d.emergencyHash)||!fields(c,['processesStopped','effectsReviewed','causeRepaired','evidence'])||
      c.processesStopped!==true||c.effectsReviewed!==true||c.causeRepaired!==true||!text(c.evidence)||!c.evidence.trim()||c.evidence.length>4000||
      !fields(result,['record','resolved','remaining','workersStarted','effectsPreserved','emergencyCleared'])||result.record!==r.id||
      JSON.stringify(result.resolved)!==JSON.stringify(d.incidents)||!texts(result.remaining)||result.workersStarted!==false||result.effectsPreserved!==true||result.emergencyCleared!==(d.emergencyHash!==null))bad(kind);
    if(r.memoir!==''&&(d.emergencyHash!==null||!d.incidents.length||d.incidents.some((id:string)=>{
      const incident=rows.get(id);return incident?.kind!=='incident'||incident.data.scope==='instance'||rows.get(incident.memoir)?.data.budget!==r.memoir;
    })))bad('recovery-owner');
  }
  if(kind==='client-call'){
    if(!known(r.actor,'account')||rows.get(r.actor)!.memoir!==r.memoir)bad(kind);
    if(d.resultRemoved===true){if(!fields(d,['signature','resultRemoved'])||!hash(d.signature))bad(kind);return;}
    if(!fields(d,['signature','command','context','contentMemoirs'],['packet','acknowledged'])||!hash(d.signature)||!text(d.command)||!texts(d.contentMemoirs)||!d.contentMemoirs.includes(r.memoir))bad(kind);
    if(!d.packet)return; // The selector refuses incomplete requests explicitly.
    const p=d.packet;
    if(!fields(p,['contract','result','teaching','memoirs','requestId'],['context','identities','doors','requiredTeaching','sharedTeaching','discovery'])||!fields(p.contract,['api','teaching'],['version'])||!validContract(p.contract)||
      !fields(p.result,['content'],['isError'])||!Array.isArray(p.result.content)||!Array.isArray(p.teaching)||!texts(p.memoirs)||!text(p.requestId)||
      !Array.isArray(p.identities)||!p.identities.every((i:any)=>fields(i,['name','memoir'])&&text(i.name)&&text(i.memoir)&&d.contentMemoirs.includes(i.memoir))||
      p.doors!==undefined&&!validDeliveredDoors(p.doors)||(p.context??null)!==d.context)bad(kind);
    if(p.requiredTeaching!==undefined&&(!Array.isArray(p.requiredTeaching)||p.requiredTeaching.length>512||!p.requiredTeaching.every((id:any)=>text(id)&&id.startsWith('sys_'))))bad('client-required-teaching');
    if(p.sharedTeaching!==undefined&&!validSharedTeaching(p.sharedTeaching))bad('client-shared-teaching');
    if(p.discovery!==undefined){const c=p.discovery as import('./legacy-command-contract.ts').LegacyCommandContract & {identity?:string;participant?:string;view?:string;testMode?:boolean;routes?:any[]};
      if(!fields(c,['api','teaching'],['version','identity','participant','routes','view','testMode'])||!validContract(c)||c.identity!==undefined&&!text(c.identity)||c.participant!==undefined&&(!text(c.participant)||c.participant!==r.actor)||c.view!==undefined&&!['external','owner'].includes(c.view)||c.testMode!==undefined&&typeof c.testMode!=='boolean'||
        c.routes!==undefined&&(!Array.isArray(c.routes)||c.routes.length>128||!c.routes.every((route:any)=>fields(route,['issuer','target','endpoint','grant','name'])&&Object.values(route).every(text))))bad('client-discovery');
    }
    if(d.context!==null&&!rows.hasContext(r.actor,d.context))bad('client-context');
  }
  if(kind==='teaching-update'){
    const required=['update','mode','at','oldRelease','newRelease','changedPages','failedTasks','stoppedTasks','faultedTasks','staleOwnerCleared'];
    if(!fields(d,required,['release','version','backup','storage','interruptedConversion','removedByMemoirAdministration','reconciledRetirements'])||d.update!==r.id||d.mode!=='routine'||!date(d.at)||!hash(d.oldRelease)||!hash(d.newRelease)||
      !['changedPages','failedTasks','stoppedTasks','faultedTasks'].every(k=>texts(d[k]))||
      d.reconciledRetirements!==undefined&&(!texts(d.reconciledRetirements)||!d.reconciledRetirements.every((id:string)=>id.startsWith('sys_')&&rows.get(id)?.kind==='page'&&rows.get(id)?.memoir==='system')))bad(kind);
  }
}

/** Only the storage destination is a later update consumer; paths and diagnostic
 * text are incidental. Preserve IDs, hashes, dates and counts after removal. */
export function removalTeachingProjection(r:RecordRow,rows:RemovalLookup){
  validateRemovalRow(r,rows);const d=r.data;
  if(d.storage!==undefined&&(!object(d.storage)||d.storage.to!=='3'))bad('teaching-storage');
  return {update:d.update,mode:d.mode,at:d.at,oldRelease:d.oldRelease,newRelease:d.newRelease,
    changedPages:d.changedPages,failedTasks:d.failedTasks,stoppedTasks:d.stoppedTasks,faultedTasks:d.faultedTasks,
    ...(d.reconciledRetirements!==undefined?{reconciledRetirements:d.reconciledRetirements}:{}),
    staleOwnerCleared:!!d.staleOwnerCleared,...(d.storage?{storage:{to:'3'}}:{}),removedByMemoirAdministration:true};
}
